import { readdir } from 'node:fs/promises';
import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { bookForCustomer } from '@/modules/bookings';
import { balanceOf } from '@/modules/billing';
import { addCustomer } from '@/modules/customers';
import * as proofs from '@/modules/payment-proofs';
import { checkProof, listProofs, openProof, proofsOfInvoice, sendProof } from '@/modules/payment-proofs';
import { database } from '@/platform/database';
import { LARGEST_FILE, openFile } from '@/platform/files';
import { attackActions, fitsText } from '../support/attacks';
import { accountant, addBooking, addTrip, comingDay, PHOTO, sendPayment, statusOf, type TestTrip } from '../support/shop';
import { addPerson, one, outcomeOf, refusalOf, whileChanging, type TestPerson } from '../support/world';

let number = 0;
const details = () => ({ amount: '6,000', reference: `Transfer ${(number += 1)}`, file: PHOTO });

// A trip of somebody who has no account, booked by travel staff.
async function walkIn(staff: TestPerson): Promise<{ bookingId: number; invoiceId: number }> {
  const customerId = await addCustomer(staff, { name: 'Benito Luna', email: '', phone: '0900 123 4567', address: '', note: '' });
  const input = { serviceId: await addTrip('any_date'), departureId: '', startsOn: comingDay(60), people: '2', note: '' };
  const bookingId = await bookForCustomer(staff, { ...input, customerId });
  const { invoice_id } = await one<{ invoice_id: string }>(sql`SELECT invoice_id FROM bookings WHERE id = ${bookingId}`);
  return { bookingId, invoiceId: Number(invoice_id) };
}
const tripOf = async (actor: TestPerson) => (actor.role === 'customer' ? addBooking({ customer: actor }) : walkIn(actor));
const sent = async (): Promise<TestTrip & { proofId: number }> => {
  const trip = await addBooking();
  return { ...trip, proofId: await sendPayment(trip, '6,000') };
};

attackActions(
  'payment proofs',
  proofs,
  {
    listProofs: { run: listProofs, who: ['manager', 'accounting'], good: () => ({}), changes: [] },
    proofsOfInvoice: {
      run: (actor, input: { invoiceId: unknown }) => proofsOfInvoice(actor, input.invoiceId),
      who: ['manager', 'accounting', 'travel_staff', 'customer'],
      good: async () => ({ invoiceId: (await sent()).invoiceId }),
      changes: [],
      accepts: { invoiceId: (value) => value === '999999999' },
    },
    openProof: {
      run: (actor, input: { proofId: unknown }) => openProof(actor, input.proofId),
      who: ['accounting', 'manager'],
      good: async () => ({ proofId: (await sent()).proofId }),
      changes: ['audit_entries', 'audit_tip'],
      quiet: true,
    },
    sendProof: {
      run: sendProof,
      who: ['customer', 'travel_staff'],
      good: async (actor) => ({ ...details(), invoiceId: (await tripOf(actor as TestPerson)).invoiceId }),
      changes: ['payment_proofs', 'payments'],
      accepts: { reference: fitsText(60), amount: (value) => value === '1.5' },
    },
    checkProof: {
      run: checkProof,
      who: ['accounting'],
      good: async () => ({ proofId: (await sent()).proofId, decision: 'rejected', reason: 'The photo is blurred' }),
      changes: ['payment_proofs', 'payments'],
      optional: [],
      accepts: { reason: fitsText(300) },
    },
  },
  [],
);

describe('sending a payment', () => {
  it('is only for the own trip', async () => {
    const trip = await addBooking();
    for (const person of [await addPerson('customer'), await addPerson('travel_staff')]) {
      const { refusal, changed } = await outcomeOf(() => sendProof(person, { ...details(), invoiceId: trip.invoiceId }));
      expect(refusal, person.role).toMatch(/does not exist/);
      expect(changed).toEqual([]);
      await sendPayment(trip, '10');
      expect(await proofsOfInvoice(person, trip.invoiceId)).toEqual([]);
    }
    expect((await proofsOfInvoice(trip.customer, trip.invoiceId)).length).toBeGreaterThan(0);
  });

  it('leaves no file behind when it is refused', async () => {
    const trip = await addBooking();
    const count = async () => (await readdir(process.env.FILE_FOLDER ?? '')).length;
    await sendPayment(trip, '1');
    const before = await count();
    await refusalOf(() => sendProof(trip.customer, { ...details(), amount: '90,000', invoiceId: trip.invoiceId }));
    expect(await count()).toBe(before);
  });

  it('counts a reference once for a customer, until it is rejected', async () => {
    const customer = await addPerson('customer');
    const [first, second] = [await addBooking({ customer }), await addBooking({ customer })];
    const input = { ...details(), reference: 'Same 1' };
    await sendProof(customer, { ...input, invoiceId: first.invoiceId });
    expect(await refusalOf(() => sendProof(customer, { ...input, reference: 'SAME 1', invoiceId: second.invoiceId }))).toMatch(/already sent/);
    const { id } = await one<{ id: string }>(sql`SELECT max(id) AS id FROM payment_proofs`);
    await checkProof(await accountant(), { proofId: id, decision: 'rejected', reason: 'Not in the bank' });
    await sendProof(customer, { ...input, invoiceId: second.invoiceId });
    const stranger = await addBooking();
    await sendProof(stranger.customer, { ...input, invoiceId: stranger.invoiceId });
  });

  it('takes a real photo or PDF and nothing else', async () => {
    const trip = await addBooking();
    const text = (value: string) => new TextEncoder().encode(value);
    const huge = new Uint8Array(LARGEST_FILE + 1);
    huge.set(PHOTO);
    for (const file of [text('<html><script>'), text('GIF89a'), new Uint8Array([0xff, 0xd8]), text(' %PDF-'), huge, new Uint8Array(0), 'photo.png', { bytes: PHOTO }]) {
      await refusalOf(() => sendProof(trip.customer, { ...details(), file, invoiceId: trip.invoiceId }));
    }
    for (const file of [text('%PDF-1.7'), new Uint8Array([0xff, 0xd8, 0xff, 0xe0])]) {
      await sendProof(trip.customer, { ...details(), amount: '10', file, invoiceId: trip.invoiceId });
    }
    for (const key of ['../../.env', 'a.png', `${crypto.randomUUID()}.exe`]) await expect(openFile(key)).rejects.toThrow(/not the key/);
  });
});

describe('checking a payment', () => {
  it('settles the invoice and confirms the trip', async () => {
    const trip = await sent();
    const { changed } = await outcomeOf(async () => checkProof(await accountant(), { proofId: trip.proofId, decision: 'verified', reason: 'ignored' }));
    expect(changed).toEqual(['audit_entries', 'audit_tip', 'bookings', 'payment_proofs', 'payments', 'service_orders']);
    expect(await balanceOf(database(), trip.invoiceId)).toMatchObject({ paid: 600_000, waiting: 0 });
    expect(await statusOf(trip.bookingId)).toBe('confirmed');
  });

  it('happens once, whoever is first', async () => {
    const trip = await sent();
    const accounting = await accountant();
    const answers = ['verified', 'rejected', 'verified'].map((decision) => checkProof(accounting, { proofId: trip.proofId, decision, reason: 'No' }));
    expect((await Promise.allSettled(answers)).filter((one) => one.status === 'fulfilled')).toHaveLength(1);
    expect(await refusalOf(() => checkProof(accounting, { proofId: trip.proofId, decision: 'verified', reason: '' }))).toMatch(/already checked/);
    expect(await refusalOf(() => checkProof(accounting, { proofId: 999_999, decision: 'verified', reason: '' }))).toMatch(/does not exist/);
  });

  it('needs a reason to reject, and then the money is owed as before', async () => {
    const trip = await sent();
    const accounting = await accountant();
    expect(await refusalOf(() => checkProof(accounting, { proofId: trip.proofId, decision: 'rejected', reason: ' ' }))).toMatch(/what is wrong/);
    await checkProof(accounting, { proofId: trip.proofId, decision: 'rejected', reason: 'Too blurred' });
    expect(await balanceOf(database(), trip.invoiceId)).toMatchObject({ paid: 0, waiting: 0, owed: 2_000_000 });
    expect((await proofsOfInvoice(trip.customer, trip.invoiceId))[0]).toMatchObject({ status: 'rejected', reason: 'Too blurred' });
    expect(await statusOf(trip.bookingId)).toBe('pending');
  });

  it('waits for an invoice that is being changed', async () => {
    const trip = await sent();
    const accounting = await accountant();
    await whileChanging(sql`UPDATE invoices SET title = 'New title' WHERE id = ${trip.invoiceId}`, () =>
      checkProof(accounting, { proofId: trip.proofId, decision: 'verified', reason: '' }),
    );
    const { summary } = await one<{ summary: string }>(sql`SELECT summary FROM audit_entries WHERE action = 'Verify payment' ORDER BY id DESC LIMIT 1`);
    expect(summary).toContain('New title');
  });
});

describe('the photo of a payment', () => {
  it('opens for its customer, accounting and the manager, and leaves a trace', async () => {
    const trip = await sent();
    for (const person of [trip.customer, await accountant(), await addPerson('manager')]) {
      const { result, changed } = await outcomeOf(() => openProof(person, trip.proofId));
      expect(result).toEqual({ type: 'image/png', bytes: PHOTO });
      expect(changed).toEqual(['audit_entries', 'audit_tip']);
    }
    for (const person of [await addPerson('customer'), await addPerson('travel_staff'), await addPerson('tour_guide'), await addPerson('administrator')]) {
      const { refusal, changed } = await outcomeOf(() => openProof(person, trip.proofId));
      expect(refusal, person.role).not.toBeNull();
      expect(changed).toEqual([]);
    }
  });

  it('never tells where the file is', async () => {
    const trip = await sent();
    const lists = [await proofsOfInvoice(trip.customer, trip.invoiceId), (await listProofs(await accountant(), {})).proofs];
    expect(JSON.stringify(lists)).not.toMatch(/fileKey|\.png/);
    expect((await listProofs(await accountant(), { status: 'verified' })).proofs.every(({ status }) => status === 'verified')).toBe(true);
    expect((await listProofs(await accountant(), { status: 'king' })).total).toBe(0);
  });
});
