import { and, count, desc, eq, inArray } from 'drizzle-orm';
import { bigint, pgEnum, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { requireOneOf, requirePermission, type Actor } from '@/modules/access';
import { record } from '@/modules/audit';
import { dropPayment, expectPayment, lockInvoice, settle } from '@/modules/billing';
import { customersByIds } from '@/modules/customers';
import { announce } from '@/modules/events';
import { change, database, isDuplicate, type Queries } from '@/platform/database';
import { openFile, readUpload, withStoredFile, type StoredFile } from '@/platform/files';
import { optional, readChoice, readId, readMoney, readText } from '@/platform/input';
import { pageOf, type Pages } from '@/platform/lists';
import { showMoney } from '@/platform/money';
import { Refusal } from '@/platform/refusal';

// Finds out whether a transfer arrived. The customer sends a photo of it, and accounting compares it with the bank. This
// is one source of money for `billing`, which knows it only by the name below.

const SOURCE = 'proof';
export const PROOF_STATUSES = ['pending', 'verified', 'rejected'] as const;

const number = (name: string) => bigint(name, { mode: 'number' });

const proofs = pgTable('payment_proofs', {
  id: number('id').primaryKey().generatedAlwaysAsIdentity(),
  invoiceId: number('invoice_id').notNull(),
  customerId: number('customer_id').notNull(),
  amount: number('amount').notNull(),
  reference: text().notNull(),
  fileKey: text('file_key').notNull(),
  status: pgEnum('proof_status', PROOF_STATUSES)().notNull().default('pending'),
  sentBy: text('sent_by').notNull(),
  checkedBy: text('checked_by'),
  reason: text(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

type Row = typeof proofs.$inferSelect;
export type Proof = Omit<Row, 'fileKey'>;
export type ProofStatus = Row['status'];

const shown = ({ fileKey: _, ...proof }: Row): Proof => proof;

// READING

export async function listProofs(actor: Actor, filter: { status?: string; page?: number }): Promise<Pages & { proofs: (Proof & { customer: string })[] }> {
  requirePermission(actor, 'payments.view');
  const from = database();
  const where = inArray(proofs.status, PROOF_STATUSES.filter((status) => status === (filter.status || 'pending')));
  const [found] = await from.select({ total: count() }).from(proofs).where(where);
  const { limit, offset, ...place } = pageOf(found?.total ?? 0, filter.page);
  const rows = await from.select().from(proofs).where(where).orderBy(desc(proofs.id)).limit(limit).offset(offset);
  const customers = await customersByIds(from, rows.map((row) => row.customerId));
  return { ...place, proofs: rows.map((row) => ({ ...shown(row), customer: customers.get(row.customerId)?.name ?? '' })) };
}

export async function waitingProofs(from: Queries): Promise<number> {
  const [found] = await from.select({ total: count() }).from(proofs).where(eq(proofs.status, 'pending'));
  return found?.total ?? 0;
}

// The key of every file that a proof points to.
export async function filesOfProofs(from: Queries): Promise<string[]> {
  return (await from.select({ fileKey: proofs.fileKey }).from(proofs)).map(({ fileKey }) => fileKey);
}

// A customer owns the proofs of their own invoices. Travel staff send one only for a customer who cannot do it online.
async function belongsTo(from: Queries, actor: Actor, customerId: number): Promise<boolean> {
  const customer = (await customersByIds(from, [customerId])).get(customerId);
  return actor.role === 'customer' ? customer?.accountId === actor.accountId : customer?.online === false;
}

export async function proofsOfInvoice(actor: Actor, invoiceId: unknown): Promise<Proof[]> {
  requireOneOf(actor, 'payments.view', 'payments.send', 'trips.own');
  const rows = await database().select().from(proofs).where(eq(proofs.invoiceId, readId(invoiceId, 'an invoice'))).orderBy(desc(proofs.id));
  const [first] = rows;
  if (!first || (!actor.permissions.has('payments.view') && !(await belongsTo(database(), actor, first.customerId)))) return [];
  return rows.map(shown);
}

// Opens the photo, for the same people who see the payment in the list above. It is recorded, because it can show a bank
// account.
export async function openProof(actor: Actor, proofId: unknown): Promise<StoredFile> {
  requireOneOf(actor, 'payments.view', 'payments.send', 'trips.own');
  const id = readId(proofId, 'a payment');
  const [proof] = await database().select().from(proofs).where(eq(proofs.id, id));
  if (!proof || (!actor.permissions.has('payments.view') && !(await belongsTo(database(), actor, proof.customerId)))) {
    throw new Refusal('That payment does not exist.');
  }
  await change(async (tx) =>
    record(tx, actor, { action: 'Open payment proof', subject: 'Payments', subjectId: id, summary: `Payment ${proof.reference} was opened` }),
  );
  return openFile(proof.fileKey);
}

// CHANGING

export async function sendProof(actor: Actor, input: { invoiceId: unknown; amount: unknown; reference: unknown; file: unknown }): Promise<void> {
  requirePermission(actor, 'payments.send');
  const invoiceId = readId(input.invoiceId, 'an invoice');
  const amount = readMoney(input.amount, 'amount', 'amount', 100, 100_000_000);
  const reference = readText(input.reference, 'reference', 'reference number', 60);
  const upload = readUpload(input.file, 'file');
  try {
    await withStoredFile(upload, (fileKey) =>
      change(async (tx) => {
        const invoice = await lockInvoice(tx, invoiceId);
        if (!(await belongsTo(tx, actor, invoice.customerId))) throw new Refusal('That invoice does not exist.');
        const [proof] = await tx
          .insert(proofs)
          .values({ invoiceId, customerId: invoice.customerId, amount, reference, fileKey, sentBy: actor.name })
          .returning();
        if (!proof) throw new Error('The payment was not saved.');
        await expectPayment(tx, { invoiceId, amount, source: SOURCE, reference: String(proof.id) });
        record(tx, actor, {
          action: 'Send payment proof',
          subject: 'Payments',
          subjectId: proof.id,
          summary: `${invoice.title}: ${showMoney(amount)}, reference ${reference}`,
        });
      }),
    );
  } catch (error) {
    if (isDuplicate(error)) throw new Refusal('A payment with this reference number was already sent.', 'reference');
    throw error;
  }
}

export async function checkProof(actor: Actor, input: { proofId: unknown; decision: unknown; reason: unknown }): Promise<void> {
  requirePermission(actor, 'payments.check');
  const id = readId(input.proofId, 'a payment');
  const status = readChoice(input.decision, ['verified', 'rejected'], 'decision', 'answer');
  const reason = optional(input.reason, (value) => readText(value, 'reason', 'reason', 300));
  if (status === 'rejected' && !reason) throw new Refusal('Say what is wrong, so the customer can send it again.', 'reason');
  await change(async (tx) => {
    const [found] = await tx.select().from(proofs).where(eq(proofs.id, id));
    if (!found) throw new Refusal('That payment does not exist.');
    const invoice = await lockInvoice(tx, found.invoiceId);
    const [proof] = await tx
      .update(proofs)
      .set({ status, checkedBy: actor.name, reason: status === 'rejected' ? reason : null })
      .where(and(eq(proofs.id, id), eq(proofs.status, 'pending')))
      .returning();
    if (!proof) throw new Refusal('This payment was already checked.');
    record(tx, actor, {
      action: status === 'verified' ? 'Verify payment' : 'Reject payment',
      subject: 'Payments',
      subjectId: id,
      summary: `${invoice.title}: ${showMoney(proof.amount)}, reference ${proof.reference}`,
      after: status === 'rejected' ? { reason } : {},
    });
    const payment = { invoiceId: proof.invoiceId, source: SOURCE, reference: String(id) };
    if (status === 'verified') await settle(tx, actor, { ...payment, amount: proof.amount });
    else await dropPayment(tx, payment);
    await announce(tx, actor, 'payment checked', { invoiceId: proof.invoiceId, amount: proof.amount, reason: proof.reason });
  });
}
