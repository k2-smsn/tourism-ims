import { and, eq, isNull, sql } from 'drizzle-orm';
import { record } from '@/modules/audit';
import { change, database, isDuplicate, type Change } from '@/platform/database';
import { environment } from '@/platform/environment';
import { readEmail, readPersonName } from '@/platform/input';
import { sendMail, type Mail } from '@/platform/mail';
import { Refusal } from '@/platform/refusal';
import { countAttempt, forgetPasswordAttempts } from './attempts';
import { hashOf, newCode } from './codes';
import { hashPassword, readNewPassword } from './passwords';
import { closeSessions, openSession, visitorPerson, type Visitor } from './sessions';
import { accountLinks, accounts } from './tables';

type Account = typeof accounts.$inferSelect;
type Link = typeof accountLinks.$inferSelect;

const HOURS = { sign_up: 24, reset: 1, invitation: 72 } as const;
const expired = 'This link has expired or was already used. Please ask for a new one.';

// ASKING FOR A LINK

async function saveLink(tx: Change, link: Pick<Link, 'purpose' | 'email' | 'accountId'>, hours: number): Promise<string> {
  await closeLinks(tx, link.email);
  const code = newCode();
  await tx
    .insert(accountLinks)
    .values({ ...link, codeHash: hashOf(code), expiresAt: sql`now() + make_interval(hours => ${hours})` });
  return code;
}

// Only the newest link to an email address works.
export async function closeLinks(tx: Change, email: string): Promise<void> {
  await tx
    .update(accountLinks)
    .set({ usedAt: sql`now()` })
    .where(and(eq(accountLinks.email, email), isNull(accountLinks.usedAt)));
}

export async function savePasswordLink(tx: Change, account: Account): Promise<Mail> {
  const invited = account.status === 'invited';
  const code = await saveLink(
    tx,
    { purpose: 'choose_password', email: account.email, accountId: account.id },
    invited ? HOURS.invitation : HOURS.reset,
  );
  const link = `${environment.siteUrl}/choose-password?link=${code}`;
  return invited
    ? {
        to: account.email,
        subject: 'Your Islaya staff account',
        text: `An account was made for you at Islaya. Choose your password to start using it:\n\n${link}\n\nThe link works once, for three days.`,
      }
    : {
        to: account.email,
        subject: 'Choose a new Islaya password',
        text: `Open this link to choose a new password:\n\n${link}\n\nThe link works once, for one hour. If this was not you, ignore this email and your password stays the same.`,
      };
}

const SAME_TIME = 700;

// The answer takes the same time for a known and an unknown email.
async function inTheSameTime(work: () => Promise<void>): Promise<void> {
  const [result] = await Promise.allSettled([work(), new Promise((done) => setTimeout(done, SAME_TIME))]);
  if (result.status === 'rejected') throw result.reason;
}

// Starts an account. Nothing tells the visitor whether the email already has one. The email itself does.
export async function requestSignUp(visitor: Visitor, input: { email: unknown }): Promise<void> {
  const email = readEmail(input.email);
  await countAttempt('link', email, visitor.address);
  await inTheSameTime(async () => {
    const mail = await change(async (tx): Promise<Mail> => {
      const [existing] = await tx.select().from(accounts).where(eq(accounts.email, email));
      if (existing) {
        return {
          to: email,
          subject: 'You already have an Islaya account',
          text: `Somebody asked for a new account with this email, but you already have one. Sign in, or choose a new password if you forgot it:\n\n${environment.siteUrl}/forgot-password\n\nIf this was not you, there is nothing to do.`,
        };
      }
      const code = await saveLink(tx, { purpose: 'sign_up', email, accountId: null }, HOURS.sign_up);
      return {
        to: email,
        subject: 'Finish your Islaya account',
        text: `Open this link to finish your account:\n\n${environment.siteUrl}/sign-up/finish?link=${code}\n\nThe link works once, for 24 hours. If this was not you, ignore this email and no account is made.`,
      };
    });
    await sendMail(mail);
  });
}

export async function requestPasswordLink(visitor: Visitor, input: { email: unknown }): Promise<void> {
  const email = readEmail(input.email);
  await countAttempt('link', email, visitor.address);
  await inTheSameTime(async () => {
    const mail = await change(async (tx) => {
      const [account] = await tx.select().from(accounts).where(eq(accounts.email, email)).for('update');
      if (!account || account.status !== 'active') return null;
      record(tx, visitorPerson(visitor), {
        action: 'Ask for password link',
        subject: 'Accounts',
        subjectId: account.id,
        summary: `A password link was sent to ${account.name}`,
      });
      return savePasswordLink(tx, account);
    });
    if (mail) await sendMail(mail);
  });
}

// USING A LINK

const usable = (code: string, purpose: Link['purpose']) =>
  and(
    eq(accountLinks.codeHash, hashOf(code)),
    eq(accountLinks.purpose, purpose),
    isNull(accountLinks.usedAt),
    sql`${accountLinks.expiresAt} > now()`,
  );

// The email a link was sent to, or null when the link does not work.
export async function findLink(purpose: Link['purpose'], code: unknown): Promise<string | null> {
  if (typeof code !== 'string') return null;
  const [link] = await database().select().from(accountLinks).where(usable(code, purpose));
  return link?.email ?? null;
}

// Uses up the link. Of two people with the same link, only the first one gets it.
async function takeLink(tx: Change, purpose: Link['purpose'], code: string): Promise<Link> {
  const [link] = await tx
    .update(accountLinks)
    .set({ usedAt: sql`now()` })
    .where(usable(code, purpose))
    .returning();
  if (!link) throw new Refusal(expired);
  return link;
}

export async function finishSignUp(
  visitor: Visitor,
  input: { link: unknown; name: unknown; password: unknown; agreed: unknown },
): Promise<string> {
  if (typeof input.link !== 'string') throw new Refusal(expired);
  const code = input.link;
  const name = readPersonName(input.name, 'name');
  const password = readNewPassword(input.password);
  if (input.agreed !== 'yes') {
    throw new Refusal('Please allow Islaya to use your details to prepare your trips.', 'agreed');
  }
  if (!(await findLink('sign_up', code))) throw new Refusal(expired);
  const passwordHash = await hashPassword(password);
  try {
    return await change(async (tx) => {
      const { email } = await takeLink(tx, 'sign_up', code);
      const [account] = await tx
        .insert(accounts)
        .values({ email, name, role: 'customer', status: 'active', passwordHash })
        .returning();
      if (!account) throw new Error('The account was not saved.');
      record(
        tx,
        { accountId: account.id, name, role: 'customer', address: visitor.address },
        { action: 'Sign up', subject: 'Accounts', subjectId: account.id, summary: `${name} made an account` },
      );
      return openSession(tx, account, visitor.address);
    });
  } catch (error) {
    if (isDuplicate(error)) throw new Refusal('This email already has an account. Sign in instead.');
    throw error;
  }
}

// Sets the first password of an invited person, or a new one for somebody who forgot it. It does not sign in, and it
// signs out every device, because the old password may have been known to somebody else.
export async function choosePassword(visitor: Visitor, input: { link: unknown; password: unknown }): Promise<void> {
  if (typeof input.link !== 'string') throw new Refusal(expired);
  const code = input.link;
  const password = readNewPassword(input.password);
  const [seen] = await database().select().from(accountLinks).where(usable(code, 'choose_password'));
  if (!seen?.accountId) throw new Refusal(expired);
  const { accountId, email } = seen;
  const passwordHash = await hashPassword(password);

  await change(async (tx) => {
    // The account is locked before its link, in the same order as when an administrator closes the account.
    const [account] = await tx.select().from(accounts).where(eq(accounts.id, accountId)).for('update');
    await takeLink(tx, 'choose_password', code);
    if (!account || account.status === 'inactive') throw new Refusal('This account is closed. Please contact the office.');
    await tx.update(accounts).set({ passwordHash, status: 'active' }).where(eq(accounts.id, account.id));
    await closeSessions(tx, account.id);
    record(
      tx,
      { accountId: account.id, name: account.name, role: account.role, address: visitor.address },
      {
        action: 'Choose password',
        subject: 'Accounts',
        subjectId: account.id,
        summary: `${account.name} chose a new password`,
        before: { status: account.status },
        after: { status: 'active' },
      },
    );
  });
  await forgetPasswordAttempts(email);
}

