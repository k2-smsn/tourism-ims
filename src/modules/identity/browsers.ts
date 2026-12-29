import { randomBytes } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { database } from '@/platform/database';
import { sealOf } from '@/platform/seal';
import { hashOf } from './codes';
import type { Visitor } from './sessions';
import { accounts } from './tables';

// BROWSERS THAT ARE KNOWN
// Anybody can use up the attempts for an email with wrong passwords. A browser in which somebody was signed in to the
// account before counts by itself, so a stranger cannot lock that person out.
//
// The browser keeps a code of its own and one seal for each of its accounts. A seal holds the password as well, so after a
// new password only the browser that chose it is known.

type Account = Pick<typeof accounts.$inferSelect, 'email' | 'passwordHash'>;

const MOST_ACCOUNTS = 8;

const sealFor = (code: string, { email, passwordHash }: Account) => sealOf('browser', code, email, passwordHash ?? '');

function read(browser: string | undefined): { code: string; seals: string[] } {
  const [code = '', ...seals] = (browser ?? '').split('.');
  return { code, seals: seals.slice(0, MOST_ACCOUNTS) };
}

// The email and address that an attempt counts for.
export async function countedAs(visitor: Visitor, email: string, account: Account | undefined): Promise<{ email: string; address: string }> {
  const { code, seals } = read(visitor.browser);
  if (!account?.passwordHash || !seals.includes(await sealFor(code, account))) return { email, address: visitor.address };
  const known = `${email} in browser ${code}`;
  return { email: known, address: hashOf(known) };
}

// Returns what the browser has to keep, after somebody showed that the account is theirs.
export async function rememberBrowser(browser: string | undefined, accountId: number): Promise<string> {
  const before = read(browser);
  const code = /^[\w-]{43}$/.test(before.code) ? before.code : randomBytes(32).toString('base64url');
  const [account] = await database().select().from(accounts).where(eq(accounts.id, accountId));
  if (!account?.passwordHash) throw new Error('Only an account with a password can be remembered.');
  const seal = await sealFor(code, account);
  return [code, seal, ...before.seals.filter((one) => one !== seal)].slice(0, MOST_ACCOUNTS + 1).join('.');
}
