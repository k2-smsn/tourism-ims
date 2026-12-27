import { and, asc, count, desc, eq, exists, ilike, inArray, or, type SQL } from 'drizzle-orm';
import { requirePermission, type Actor } from '@/modules/access';
import { record } from '@/modules/audit';
import { customerIdsNamed, customerOf, customersByIds } from '@/modules/customers';
import { announce } from '@/modules/events';
import { clock } from '@/platform/clock';
import { change, database, type Queries } from '@/platform/database';
import { readChoice, readId, readMoney, readText } from '@/platform/input';
import { containing, pageOf, type Pages } from '@/platform/lists';
import { showMoney } from '@/platform/money';
import { Refusal } from '@/platform/refusal';
import { balanceOf, balancesOf, type Balance } from './balance';
import { lockInvoice, returnExcess } from './ledger';
import { invoices, lines, payments, refunds, type Invoice, type InvoiceLine, type Payment, type Refund } from './tables';

// READING

export interface InvoiceRow extends Invoice {
  customer: string;
  balance: Balance;
}

export interface InvoiceView extends InvoiceRow {
  lines: InvoiceLine[];
  payments: Payment[];
  refunds: Refund[];
}

const waitingRefund = (from: Queries) =>
  exists(from.select().from(refunds).where(and(eq(refunds.invoiceId, invoices.id), eq(refunds.status, 'pending'))));

export async function listInvoices(
  actor: Actor,
  filter: { search?: string; show?: string; page?: number },
): Promise<Pages & { invoices: InvoiceRow[] }> {
  requirePermission(actor, 'invoices.view');
  const from = database();
  const conditions: (SQL | undefined)[] = [];
  if (filter.show === 'refunds') conditions.push(waitingRefund(from));
  if (filter.show === 'cancelled') conditions.push(eq(invoices.status, 'cancelled'));
  if (filter.search) {
    conditions.push(or(ilike(invoices.title, containing(filter.search)), inArray(invoices.customerId, await customerIdsNamed(from, filter.search))));
  }
  const where = and(...conditions);
  const [found] = await from.select({ total: count() }).from(invoices).where(where);
  const { limit, offset, ...place } = pageOf(found?.total ?? 0, filter.page);
  const rows = await from.select().from(invoices).where(where).orderBy(desc(invoices.id)).limit(limit).offset(offset);
  return { ...place, invoices: await withBalances(from, rows) };
}

async function withBalances(from: Queries, rows: Invoice[]): Promise<InvoiceRow[]> {
  const balances = await balancesOf(from, rows.map((row) => row.id));
  const customers = await customersByIds(from, rows.map((row) => row.customerId));
  return rows.flatMap((row) => {
    const balance = balances.get(row.id);
    return balance ? [{ ...row, balance, customer: customers.get(row.customerId)?.name ?? '' }] : [];
  });
}

export async function waitingRefunds(from: Queries): Promise<number> {
  const [found] = await from.select({ total: count() }).from(refunds).where(eq(refunds.status, 'pending'));
  return found?.total ?? 0;
}

async function readInvoice(from: Queries, id: number): Promise<InvoiceView | null> {
  const [row] = await withBalances(from, await from.select().from(invoices).where(eq(invoices.id, id)));
  if (!row) return null;
  return {
    ...row,
    lines: await from.select().from(lines).where(eq(lines.invoiceId, id)).orderBy(asc(lines.id)),
    payments: await from.select().from(payments).where(eq(payments.invoiceId, id)).orderBy(asc(payments.id)),
    refunds: await from.select().from(refunds).where(eq(refunds.invoiceId, id)).orderBy(asc(refunds.id)),
  };
}

export async function findInvoice(actor: Actor, invoiceId: unknown): Promise<InvoiceView | null> {
  requirePermission(actor, 'invoices.view');
  return readInvoice(database(), readId(invoiceId, 'an invoice'));
}

// Somebody else's invoice looks the same as one that does not exist.
export async function findOwnInvoice(actor: Actor, invoiceId: unknown): Promise<InvoiceView | null> {
  requirePermission(actor, 'trips.own');
  const customer = await customerOf(database(), actor);
  const invoice = await readInvoice(database(), readId(invoiceId, 'an invoice'));
  return invoice?.customerId === customer.id ? invoice : null;
}

// CHANGING

const MOST = 100_000_000;

export async function addCharge(
  actor: Actor,
  input: { invoiceId: unknown; kind: unknown; label: unknown; amount: unknown },
): Promise<void> {
  requirePermission(actor, 'invoices.manage');
  const invoiceId = readId(input.invoiceId, 'an invoice');
  const discount = readChoice(input.kind, ['charge', 'discount'], 'kind', 'kind') === 'discount';
  const label = readText(input.label, 'label', 'description', 200);
  const amount = readMoney(input.amount, 'amount', 'amount', 100, MOST);
  await change(async (tx) => {
    const invoice = await lockInvoice(tx, invoiceId);
    if (invoice.status !== 'open') throw new Refusal('This invoice is cancelled.');
    const { total } = await balanceOf(tx, invoiceId);
    if (discount && amount > total) throw new Refusal(`The price is ${showMoney(total)}, so the discount cannot be more.`, 'amount');
    await tx.insert(lines).values({ invoiceId, label, amount: discount ? -amount : amount });
    record(tx, actor, {
      action: discount ? 'Give discount' : 'Add charge',
      subject: 'Invoices',
      subjectId: invoiceId,
      summary: `${invoice.title}: ${label}, ${showMoney(amount)}`,
      before: { total },
      after: { total: discount ? total - amount : total + amount },
    });
    await returnExcess(tx, actor, invoice, 'the price changed');
    await announce(tx, actor, 'price changed', { invoiceId, label, amount: discount ? -amount : amount });
    await announce(tx, actor, 'invoice changed', { invoiceId });
  });
}

// Says that a refund was sent, with the number of the transfer.
export async function releaseRefund(actor: Actor, input: { refundId: unknown; reference: unknown }): Promise<void> {
  requirePermission(actor, 'invoices.manage');
  const id = readId(input.refundId, 'a refund');
  const reference = readText(input.reference, 'reference', 'reference number', 100);
  await change(async (tx) => {
    const [found] = await tx.select().from(refunds).where(eq(refunds.id, id));
    if (!found) throw new Refusal('That refund does not exist.');
    const invoice = await lockInvoice(tx, found.invoiceId);
    // The amount may have been replaced while this change waited for the invoice.
    const [refund] = await tx
      .update(refunds)
      .set({ status: 'released', reference, releasedAt: clock.now() })
      .where(and(eq(refunds.id, id), eq(refunds.status, 'pending')))
      .returning();
    if (!refund) throw new Refusal('This refund was already released or replaced.');
    record(tx, actor, {
      action: 'Release refund',
      subject: 'Invoices',
      subjectId: invoice.id,
      summary: `${invoice.title}: ${showMoney(refund.amount)} was sent back, reference ${reference}`,
    });
    await announce(tx, actor, 'refund released', { invoiceId: invoice.id, amount: refund.amount, reference });
  });
}
