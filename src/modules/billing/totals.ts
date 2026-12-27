import { and, eq, gte, lt } from 'drizzle-orm';
import { endOf, startOf, today, type Day } from '@/platform/clock';
import type { Queries } from '@/platform/database';
import type { Centavos } from '@/platform/money';
import { balancesOf } from './balance';
import { invoices, payments, refunds } from './tables';

// WHAT THE REPORTS ASK
// These functions do not check the person. The module that asks has done that.

export interface Movement {
  amount: Centavos;
  at: Date;
}

// Money that arrived and money that was sent back, on the day when it happened.
export async function moneyBetween(from: Queries, first: Day, last: Day): Promise<{ payments: Movement[]; refunds: Movement[] }> {
  const arrived = await from
    .select({ amount: payments.amount, at: payments.settledAt })
    .from(payments)
    .where(and(eq(payments.status, 'settled'), gte(payments.settledAt, startOf(first)), lt(payments.settledAt, endOf(last))));
  const returned = await from
    .select({ amount: refunds.amount, at: refunds.releasedAt })
    .from(refunds)
    .where(and(eq(refunds.status, 'released'), gte(refunds.releasedAt, startOf(first)), lt(refunds.releasedAt, endOf(last))));
  const dated = (rows: { amount: Centavos; at: Date | null }[]) => rows.flatMap(({ amount, at }) => (at ? [{ amount, at }] : []));
  return { payments: dated(arrived), refunds: dated(returned) };
}

export interface OpenMoney {
  owed: Centavos;
  // The part of it that should have arrived already.
  late: Centavos;
  // Money that customers say they sent, and that nobody has checked yet.
  waiting: Centavos;
  refunding: Centavos;
}

export async function moneyOpen(from: Queries): Promise<OpenMoney> {
  const rows = await from.select({ id: invoices.id, status: invoices.status }).from(invoices);
  const balances = await balancesOf(from, rows.map((row) => row.id));
  const open: OpenMoney = { owed: 0, late: 0, waiting: 0, refunding: 0 };
  for (const { id, status } of rows) {
    const balance = balances.get(id);
    if (!balance) continue;
    open.waiting += balance.waiting;
    open.refunding += balance.refunding;
    if (status !== 'open') continue;
    open.owed += balance.owed;
    if (balance.dueOn !== null && balance.dueOn < today()) open.late += balance.owed;
  }
  return open;
}
