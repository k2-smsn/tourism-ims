import { inArray } from 'drizzle-orm';
import type { Day } from '@/platform/clock';
import type { Queries } from '@/platform/database';
import type { Centavos } from '@/platform/money';
import { invoices, lines, payments, refunds, type Invoice } from './tables';

export interface Balance {
  total: Centavos;
  // Money that arrived.
  paid: Centavos;
  // Money that somebody says is on the way.
  waiting: Centavos;
  waitingCount: number;
  refunded: Centavos;
  // Money that still has to go back.
  refunding: Centavos;
  owed: Centavos;
  // The down payment is there, so the trip can be confirmed.
  covered: boolean;
  dueOn: Day | null;
}

const sum = (rows: { amount: number }[]) => rows.reduce((total, row) => total + row.amount, 0);

// The one place that says what is owed.
export async function balancesOf(from: Queries, ids: number[]): Promise<Map<number, Balance>> {
  if (ids.length === 0) return new Map();
  const found = await from.select().from(invoices).where(inArray(invoices.id, ids));
  const allLines = await from.select().from(lines).where(inArray(lines.invoiceId, ids));
  const allPayments = await from.select().from(payments).where(inArray(payments.invoiceId, ids));
  const allRefunds = await from.select().from(refunds).where(inArray(refunds.invoiceId, ids));

  const balance = (invoice: Invoice): Balance => {
    const own = <Row extends { invoiceId: number }>(rows: Row[]) => rows.filter((row) => row.invoiceId === invoice.id);
    const waiting = own(allPayments).filter(({ status }) => status === 'waiting');
    const total = sum(own(allLines));
    const paid = sum(own(allPayments).filter(({ status }) => status === 'settled'));
    const refunded = sum(own(allRefunds).filter(({ status }) => status === 'released'));
    const refunding = sum(own(allRefunds).filter(({ status }) => status === 'pending'));
    const kept = paid - refunded - refunding;
    const owed = Math.max(0, total - kept);
    const covered = kept >= Math.min(invoice.downPayment, total);
    return {
      total, paid, waiting: sum(waiting), waitingCount: waiting.length, refunded, refunding, owed, covered,
      dueOn: owed === 0 ? null : covered ? invoice.balanceDueOn : invoice.firstDueOn,
    };
  };
  return new Map(found.map((invoice) => [invoice.id, balance(invoice)]));
}

export async function balanceOf(from: Queries, id: number): Promise<Balance> {
  const balance = (await balancesOf(from, [id])).get(id);
  if (!balance) throw new Error(`Invoice ${id} is missing.`);
  return balance;
}
