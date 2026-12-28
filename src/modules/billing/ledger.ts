import { and, eq } from 'drizzle-orm';
import { record, type Person } from '@/modules/audit';
import { announce } from '@/modules/events';
import { readSettings } from '@/modules/settings';
import { addDays, clock, today, type Day } from '@/platform/clock';
import type { Change } from '@/platform/database';
import { shareOf, showMoney, type Centavos } from '@/platform/money';
import { Refusal } from '@/platform/refusal';
import { balanceOf } from './balance';
import { invoices, lines, payments, refunds, type Invoice } from './tables';

// WHAT OTHER MODULES MAY DO
// An invoice is always held before the booking that belongs to it, so two changes never wait for each other.

const MOST_WAITING = 3;

export async function lockInvoice(tx: Change, id: number): Promise<Invoice> {
  const [invoice] = await tx.select().from(invoices).where(eq(invoices.id, id)).for('update');
  if (!invoice) throw new Refusal('That invoice does not exist.');
  return invoice;
}

const note = (tx: Change, who: Person, invoice: Pick<Invoice, 'id' | 'title'>, action: string, detail: string) =>
  record(tx, who, { action, subject: 'Invoices', subjectId: invoice.id, summary: `${invoice.title}: ${detail}` });

// The day for the rest of the money. It never lies before the day of the first payment.
async function balanceDay(tx: Change, startsOn: Day, firstDueOn: Day): Promise<Day> {
  const day = addDays(startsOn, -(await readSettings(tx)).balanceDueDays);
  return day > firstDueOn ? day : firstDueOn;
}

export async function openInvoice(
  tx: Change,
  who: Person,
  input: { customerId: number; title: string; label: string; amount: Centavos; downPaymentPercent: number; firstDueOn: Day; startsOn: Day },
): Promise<number> {
  const { customerId, title, label, amount, downPaymentPercent, firstDueOn, startsOn } = input;
  const balanceDueOn = await balanceDay(tx, startsOn, firstDueOn);
  // A trip too close for a second payment is paid in full at once.
  const downPayment = balanceDueOn === firstDueOn ? amount : shareOf(amount, downPaymentPercent);
  const [invoice] = await tx.insert(invoices).values({ customerId, title, downPayment, firstDueOn, balanceDueOn }).returning();
  if (!invoice) throw new Error('The invoice was not saved.');
  await tx.insert(lines).values({ invoiceId: invoice.id, label, amount });
  note(tx, who, invoice, 'Open invoice', showMoney(amount));
  return invoice.id;
}

// Money above the price always goes back. A refund that waits is replaced when the amount is different now.
export async function returnExcess(tx: Change, who: Person, invoice: Invoice, reason: string): Promise<void> {
  const { total, paid, refunded, refunding } = await balanceOf(tx, invoice.id);
  const excess = Math.max(0, paid - refunded - total);
  if (excess === refunding) return;
  await tx.update(refunds).set({ status: 'replaced' }).where(and(eq(refunds.invoiceId, invoice.id), eq(refunds.status, 'pending')));
  if (excess === 0) return;
  await tx.insert(refunds).values({ invoiceId: invoice.id, amount: excess, reason });
  note(tx, who, invoice, 'Plan refund', `${showMoney(excess)}, ${reason}`);
}

interface Money {
  invoiceId: number;
  amount: Centavos;
  // The module that brings the money, and its own name for this payment.
  source: string;
  reference: string;
}

// Says that money is on the way. The amount can never be more than what is left to pay.
export async function expectPayment(tx: Change, { invoiceId, amount, source, reference }: Money): Promise<void> {
  const invoice = await lockInvoice(tx, invoiceId);
  if (invoice.status !== 'open') throw new Refusal('This invoice is cancelled.');
  const { owed, waiting, waitingCount } = await balanceOf(tx, invoiceId);
  if (waitingCount >= MOST_WAITING) throw new Refusal(`${MOST_WAITING} payments are already being checked. Please wait for the answer.`);
  if (amount > owed - waiting) {
    throw new Refusal(owed === waiting ? 'Nothing is left to pay.' : `Up to ${showMoney(owed - waiting)} is left to pay.`, 'amount');
  }
  await tx.insert(payments).values({ invoiceId, amount, source, reference, status: 'waiting' });
}

// Says that the money did not arrive.
export async function dropPayment(tx: Change, { invoiceId, source, reference }: Omit<Money, 'amount'>): Promise<void> {
  await lockInvoice(tx, invoiceId);
  await tx
    .update(payments)
    .set({ status: 'dropped' })
    .where(and(eq(payments.source, source), eq(payments.reference, reference), eq(payments.status, 'waiting')));
}

// The only way in for money. The same payment counts once, however often it is reported. It is also accepted for a
// cancelled invoice, because money that arrived has to go back.
export async function settle(tx: Change, who: Person, { invoiceId, amount, source, reference }: Money): Promise<void> {
  const invoice = await lockInvoice(tx, invoiceId);
  const [known] = await tx.select().from(payments).where(and(eq(payments.source, source), eq(payments.reference, reference)));
  if (known?.status === 'settled') return;
  if (known && known.invoiceId !== invoiceId) throw new Error('This payment belongs to another invoice.');
  await tx
    .insert(payments)
    .values({ invoiceId, amount, source, reference, status: 'settled', settledAt: clock.now() })
    .onConflictDoUpdate({ target: [payments.source, payments.reference], set: { amount, status: 'settled', settledAt: clock.now() } });
  note(tx, who, invoice, 'Receive payment', showMoney(amount));
  await returnExcess(tx, who, invoice, 'more was paid than the price');
  await announce(tx, who, 'invoice changed', { invoiceId });
}

export async function addFee(tx: Change, who: Person, input: { invoiceId: number; label: string; amount: Centavos }): Promise<void> {
  const invoice = await lockInvoice(tx, input.invoiceId);
  if (input.amount === 0) return;
  await tx.insert(lines).values(input);
  note(tx, who, invoice, 'Add fee', `${input.label}, ${showMoney(input.amount)}`);
  await returnExcess(tx, who, invoice, 'the price changed');
}

// Gives the payments new days after a trip was moved.
export async function moveInvoice(tx: Change, input: { invoiceId: number; title: string; startsOn: Day }): Promise<void> {
  const { firstDueOn } = await lockInvoice(tx, input.invoiceId);
  const first = firstDueOn > today() ? firstDueOn : today();
  await tx
    .update(invoices)
    .set({ title: input.title, balanceDueOn: await balanceDay(tx, input.startsOn, first) })
    .where(eq(invoices.id, input.invoiceId));
}

// Ends an invoice. The share that is not given back becomes the new total, and the rest is refunded.
export async function cancelInvoice(
  tx: Change,
  who: Person,
  { invoiceId, refundPercent, reason }: { invoiceId: number; refundPercent: number; reason: string },
): Promise<void> {
  const invoice = await lockInvoice(tx, invoiceId);
  const { total, paid, refunded } = await balanceOf(tx, invoiceId);
  // Only money up to the price is shared. Anything above it goes back in full.
  const counted = Math.min(total, paid - refunded);
  const kept = counted - shareOf(counted, refundPercent);
  if (kept !== total) await tx.insert(lines).values({ invoiceId, label: 'Trip cancelled', amount: kept - total });
  await tx.update(invoices).set({ status: 'cancelled' }).where(eq(invoices.id, invoiceId));
  note(tx, who, invoice, 'Cancel invoice', `${refundPercent}% of the payments goes back`);
  await returnExcess(tx, who, invoice, reason);
}
