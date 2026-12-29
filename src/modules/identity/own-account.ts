import { eq } from 'drizzle-orm';
import type { Actor } from '@/modules/access';
import { record } from '@/modules/audit';
import { change, database, type Change } from '@/platform/database';
import { Refusal } from '@/platform/refusal';
import { countAttempt, forgetPasswordAttempts } from './attempts';
import { countedAs } from './browsers';
import { closeLinks } from './links';
import { hashPassword, passwordFits, readNewPassword, readPassword } from './passwords';
import { closeSessions } from './sessions';
import { accounts } from './tables';

// Used by the module that owns the profile, when the name of a person is corrected there.
export async function renameAccount(tx: Change, accountId: number, name: string): Promise<void> {
  await tx.update(accounts).set({ name }).where(eq(accounts.id, accountId));
}

export async function readOwnAccount(actor: Actor): Promise<{ email: string; name: string }> {
  const [account] = await database().select().from(accounts).where(eq(accounts.id, actor.accountId));
  if (!account) throw new Error('The account of a signed-in person is missing.');
  return { email: account.email, name: account.name };
}

// Every other device is signed out. `sessionCode` is the session that stays.
export async function changePassword(
  actor: Actor,
  sessionCode: string,
  input: { current: unknown; password: unknown },
  browser?: string,
): Promise<void> {
  const current = readPassword(input.current, 'current');
  const password = readNewPassword(input.password);
  if (current === password) throw new Refusal('Choose a password that is different from the current one.', 'password');

  const { email } = await readOwnAccount(actor);
  const [seen] = await database().select().from(accounts).where(eq(accounts.id, actor.accountId));
  // Guessing here counts like guessing at the sign-in page, so an open session is no way around the limit.
  const counted = await countedAs({ address: actor.address ?? 'unknown', browser }, email, seen);
  await countAttempt('password', counted.email, counted.address);
  if (!(await passwordFits(current, seen?.passwordHash))) {
    throw new Refusal('Your current password is incorrect.', 'current');
  }
  const passwordHash = await hashPassword(password);

  await change(async (tx) => {
    const [account] = await tx.select().from(accounts).where(eq(accounts.id, actor.accountId)).for('update');
    if (!account || account.status !== 'active' || account.passwordHash !== seen?.passwordHash) {
      throw new Refusal('Your account was just changed. Sign in again.');
    }
    await tx.update(accounts).set({ passwordHash }).where(eq(accounts.id, account.id));
    await closeSessions(tx, account.id, sessionCode);
    await closeLinks(tx, account.email);
    record(tx, actor, {
      action: 'Change password',
      subject: 'Accounts',
      subjectId: account.id,
      summary: `${account.name} changed their password`,
    });
  });
  await forgetPasswordAttempts(counted.email);
}
