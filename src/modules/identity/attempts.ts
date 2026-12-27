import { and, eq, or, sql } from 'drizzle-orm';
import { change } from '@/platform/database';
import { Refusal } from '@/platform/refusal';
import { hashOf } from './codes';
import { attempts } from './tables';

// A whole school or office can share one internet address, so an address has a higher limit than an email.
const limits = {
  password: { minutes: 15, perEmail: 5, perAddress: 30 },
  link: { minutes: 24 * 60, perEmail: 5, perAddress: 20 },
} as const;

const refusals = {
  password: 'Too many attempts. Try again in 15 minutes, or choose a new password.',
  link: 'Too many emails were asked for. Try again tomorrow, or contact the office.',
};

// Counts an attempt before it is carried out, so attempts sent at the same moment are all counted. It treats an
// unknown email like a known one, so the limit does not tell which emails have an account.
export async function countAttempt(kind: keyof typeof limits, email: string, address: string): Promise<void> {
  const { minutes, perEmail, perAddress } = limits[kind];
  const emailHash = hashOf(email);
  await change(async (tx) => {
    // The address is always locked before the email, so two attempts cannot block each other.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`${kind} address ${address}`}, 0))`);
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`${kind} email ${emailHash}`}, 0))`);
    const own = or(eq(attempts.emailHash, emailHash), eq(attempts.address, address));
    const window = sql`now() - make_interval(mins => ${minutes})`;
    await tx.delete(attempts).where(and(eq(attempts.kind, kind), own, sql`${attempts.createdAt} <= ${window}`));
    const [count] = await tx
      .select({
        byEmail: sql<number>`count(*) FILTER (WHERE ${attempts.emailHash} = ${emailHash})::int`,
        byAddress: sql<number>`count(*) FILTER (WHERE ${attempts.address} = ${address})::int`,
      })
      .from(attempts)
      .where(and(eq(attempts.kind, kind), own));
    if (!count || count.byEmail >= perEmail || count.byAddress >= perAddress) throw new Refusal(refusals[kind]);
    await tx.insert(attempts).values({ kind, emailHash, address });
  });
}

export async function forgetPasswordAttempts(email: string): Promise<void> {
  await change((tx) =>
    tx.delete(attempts).where(and(eq(attempts.kind, 'password'), eq(attempts.emailHash, hashOf(email)))),
  );
}
