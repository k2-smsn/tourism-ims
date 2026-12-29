import { eq, inArray, sql, type SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import type { Day } from '@/platform/clock';
import type { Queries } from '@/platform/database';
import type { Centavos } from '@/platform/money';
import { invoices, lines, payments, refunds, type Invoice } from './tables';

interface Sums {
  total: Centavos;
  // Money that arrived.
  paid: Centavos;
  // Money that somebody says is on the way.
  waiting: Centavos;
  waitingCount: number;
  refunded: Centavos;
  // Money that still has to go back.
  refunding: Centavos;
}

export interface Balance extends Sums {
  owed: Centavos;
  // The down payment is there, so the trip can be confirmed.
  covered: boolean;
  // What the next payment has to be: the rest of the down payment first, and then everything that is left.
  next: Centavos;
  dueOn: Day | null;
}

// The one place that says what is owed.
function balanceFrom(invoice: Invoice, sums: Sums): Balance {
  const { total, paid, waiting, refunded, refunding } = sums;
  const kept = paid - refunded - refunding;
  const owed = Math.max(0, total - kept);
  const covered = kept >= Math.min(invoice.downPayment, total);
  const open = Math.max(0, owed - waiting);
  const next = covered ? open : Math.min(open, Math.max(100, invoice.downPayment - paid - waiting));
  return { ...sums, owed, covered, next, dueOn: owed === 0 ? null : covered ? invoice.balanceDueOn : invoice.firstDueOn };
}

const sumOf = (amount: AnyPgColumn, which: SQL = sql`true`) => sql`coalesce(sum(${amount}) FILTER (WHERE ${which}), 0)`.mapWith(Number);

// Reads invoices with their balances. The database adds up, so it takes one question for any number of them.
export async function withBalance(from: Queries, which?: SQL): Promise<{ invoice: Invoice; balance: Balance }[]> {
  const price = from
    .select({ total: sumOf(lines.amount).as('total') })
    .from(lines)
    .where(eq(lines.invoiceId, invoices.id))
    .as('price');
  const money = from
    .select({
      paid: sumOf(payments.amount, eq(payments.status, 'settled')).as('paid'),
      waiting: sumOf(payments.amount, eq(payments.status, 'waiting')).as('waiting'),
      waitingCount: sql`count(*) FILTER (WHERE ${eq(payments.status, 'waiting')})`.mapWith(Number).as('waiting_count'),
    })
    .from(payments)
    .where(eq(payments.invoiceId, invoices.id))
    .as('money');
  const back = from
    .select({
      refunded: sumOf(refunds.amount, eq(refunds.status, 'released')).as('refunded'),
      refunding: sumOf(refunds.amount, eq(refunds.status, 'pending')).as('refunding'),
    })
    .from(refunds)
    .where(eq(refunds.invoiceId, invoices.id))
    .as('back');
  const rows = await from
    .select({
      invoice: invoices,
      sums: {
        total: price.total, paid: money.paid, waiting: money.waiting, waitingCount: money.waitingCount,
        refunded: back.refunded, refunding: back.refunding,
      },
    })
    .from(invoices)
    .innerJoinLateral(price, sql`true`)
    .innerJoinLateral(money, sql`true`)
    .innerJoinLateral(back, sql`true`)
    .where(which);
  return rows.map(({ invoice, sums }) => ({ invoice, balance: balanceFrom(invoice, sums) }));
}

export async function balancesOf(from: Queries, ids: number[]): Promise<Map<number, Balance>> {
  if (ids.length === 0) return new Map();
  return new Map((await withBalance(from, inArray(invoices.id, ids))).map(({ invoice, balance }) => [invoice.id, balance]));
}

export async function balanceOf(from: Queries, id: number): Promise<Balance> {
  const balance = (await balancesOf(from, [id])).get(id);
  if (!balance) throw new Error(`Invoice ${id} is missing.`);
  return balance;
}
