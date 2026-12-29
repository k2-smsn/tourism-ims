import { and, eq, ne, not, sql } from 'drizzle-orm';
import { permissionsOf, type Actor } from '@/modules/access';
import { record } from '@/modules/audit';
import { change, database, type Change } from '@/platform/database';
import { readEmail } from '@/platform/input';
import { Refusal } from '@/platform/refusal';
import { hasSeal } from '@/platform/seal';
import { countAttempt, forgetPasswordAttempts } from './attempts';
import { countedAs } from './browsers';
import { hashOf, newCode } from './codes';
import { passwordFits, readPassword } from './passwords';
import { accounts, sessions } from './tables';

const IDLE_MINUTES = 60;
// A working day. Somebody who never pauses signs in again after it, so a session that was stolen does not work for ever.
const LONGEST_HOURS = 12;

// Says in a query that a session opens nothing any more.
export const isOver = sql`(${sessions.lastSeenAt} <= now() - make_interval(mins => ${IDLE_MINUTES}) OR ${sessions.createdAt} <= now() - make_interval(hours => ${LONGEST_HOURS}))`;

// Somebody who is not signed in. Their internet address is known, and what their browser got at earlier sign-ins.
export interface Visitor {
  address: string;
  browser?: string;
}

export const visitorPerson = (visitor: Visitor) => ({
  accountId: null,
  name: 'Visitor',
  role: 'visitor',
  address: visitor.address,
});

export async function openSession(tx: Change, account: typeof accounts.$inferSelect, address: string): Promise<string> {
  const code = await newCode();
  await tx.delete(sessions).where(and(eq(sessions.accountId, account.id), isOver));
  await tx.insert(sessions).values({ codeHash: hashOf(code), accountId: account.id });
  await tx.update(accounts).set({ lastSignInAt: sql`now()` }).where(eq(accounts.id, account.id));
  record(
    tx,
    { accountId: account.id, name: account.name, role: account.role, address },
    { action: 'Sign in', subject: 'Accounts', subjectId: account.id, summary: `${account.name} signed in` },
  );
  return code;
}

// Returns the code of the new session.
export async function signIn(visitor: Visitor, input: { email: unknown; password: unknown }): Promise<string> {
  const email = readEmail(input.email);
  const password = readPassword(input.password, 'password');
  const [found] = await database().select().from(accounts).where(eq(accounts.email, email));
  const counted = await countedAs(visitor, email, found);
  await countAttempt('password', counted.email, counted.address);

  if (!(await passwordFits(password, found?.passwordHash)) || !found) {
    await change(async (tx) =>
      record(tx, visitorPerson(visitor), {
        action: 'Failed sign-in',
        subject: 'Accounts',
        subjectId: found?.id,
        summary: found ? `Wrong password for ${found.name}` : 'Unknown email address',
      }),
    );
    throw new Refusal('The email or password is incorrect.');
  }
  await forgetPasswordAttempts(counted.email);

  return change(async (tx) => {
    const [account] = await tx.select().from(accounts).where(eq(accounts.id, found.id)).for('update');
    if (!account || account.passwordHash !== found.passwordHash) throw new Refusal('The email or password is incorrect.');
    if (account.status !== 'active') throw new Refusal('This account is closed. Please contact the office.');
    return openSession(tx, account, visitor.address);
  });
}

// The account is read again for every request, so a closed account or a new role counts at once.
export async function findActor(code: string, address: string): Promise<Actor | null> {
  if (!(await hasSeal(code))) return null;
  const [row] = await database()
    .select({
      account: accounts,
      seenLately: sql<boolean>`${sessions.lastSeenAt} > now() - interval '1 minute'`,
    })
    .from(sessions)
    .innerJoin(accounts, eq(accounts.id, sessions.accountId))
    .where(and(eq(sessions.codeHash, hashOf(code)), eq(accounts.status, 'active'), not(isOver)));
  if (!row) return null;
  if (!row.seenLately) {
    await database().update(sessions).set({ lastSeenAt: sql`now()` }).where(eq(sessions.codeHash, hashOf(code)));
  }
  const { id, name, role } = row.account;
  return { accountId: id, name, role, address, permissions: await permissionsOf(role) };
}

export async function signOut(actor: Actor, code: string): Promise<void> {
  await change(async (tx) => {
    const closed = await tx
      .delete(sessions)
      .where(and(eq(sessions.codeHash, hashOf(code)), eq(sessions.accountId, actor.accountId)))
      .returning();
    if (closed.length === 0) return;
    record(tx, actor, {
      action: 'Sign out',
      subject: 'Accounts',
      subjectId: actor.accountId,
      summary: `${actor.name} signed out`,
    });
  });
}

export async function closeSessions(tx: Change, accountId: number, exceptCode?: string): Promise<void> {
  const all = eq(sessions.accountId, accountId);
  await tx.delete(sessions).where(exceptCode ? and(all, ne(sessions.codeHash, hashOf(exceptCode))) : all);
}
