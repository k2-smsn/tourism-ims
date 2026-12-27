import { lt, or, sql } from 'drizzle-orm';
import { database } from '@/platform/database';
import { IDLE_MINUTES } from './sessions';
import { accountLinks, attempts, sessions } from './tables';

// Deletes what no longer opens anything. An old link still holds an email address, also of somebody who never finished
// an account, so it is not kept longer than needed.
export async function forgetOldVisits(): Promise<number> {
  const aDayAgo = sql`now() - interval '1 day'`;
  const gone = [
    await database().delete(sessions).where(lt(sessions.lastSeenAt, sql`now() - make_interval(mins => ${IDLE_MINUTES})`)),
    await database().delete(accountLinks).where(or(lt(accountLinks.expiresAt, aDayAgo), lt(accountLinks.usedAt, aDayAgo))),
    await database().delete(attempts).where(lt(attempts.createdAt, aDayAgo)),
  ];
  return gone.reduce((sum, { rowCount }) => sum + (rowCount ?? 0), 0);
}
