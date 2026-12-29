import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { theSystem } from '@/modules/audit';
import * as billing from '@/modules/billing';
import {
  addCharge, addFee, balanceOf, balancesOf, cancelInvoice, dropPayment, expectPayment, findInvoice, findOwnInvoice, listInvoices,
  moveInvoice, openInvoice, releaseRefund, settle,
} from '@/modules/billing';
import { addDays, today } from '@/platform/clock';
import { change, database } from '@/platform/database';
import { attackActions, fitsText, madeUpId } from '../support/attacks';
import { accountant, addBooking, pay } from '../support/shop';
import { addPerson, one, outcomeOf, refusalOf, rows, whileChanging, type TestPerson } from '../support/world';

let number = 0;
const next = () => `payment ${(number += 1)}`;
const viewers = ['manager', 'travel_staff', 'accounting'] as const;

// An invoice of its own, without a booking: PHP 10,000.00 with 30 percent down.
async function add(startsIn = 60, customer?: TestPerson): Promise<number> {
  const { customerId } = customer ?? (await addPerson('customer'));
  return change((tx) =>
    openInvoice(tx, theSystem, {
      customerId, title: 'Island days', label: 'Island days for 1', amount: 1_000_000, downPaymentPercent: 30,
      firstDueOn: addDays(today(), 2), startsOn: addDays(today(), startsIn),
    }),
  );
}
const give = (invoiceId: number, amount: number, reference = next()) =>
  change((tx) => settle(tx, theSystem, { invoiceId, amount, source: 'test', reference }));
const expectMoney = (invoiceId: number, amount: number, reference = next()) =>
  change((tx) => expectPayment(tx, { invoiceId, amount, source: 'test', reference }));
const end = (invoiceId: number, refundPercent: number) =>
  change((tx) => cancelInvoice(tx, theSystem, { invoiceId, refundPercent, reason: 'cancelled' }));
const balance = (invoiceId: number) => balanceOf(database(), invoiceId);
const pendingRefund = async (invoiceId: number) =>
  Number((await one<{ id: string }>(sql`SELECT id FROM refunds WHERE invoice_id = ${invoiceId} AND status = 'pending'`)).id);

async function overpaid(): Promise<{ invoiceId: number; refundId: number }> {
  const invoiceId = await add();
  await give(invoiceId, 1_200_000);
  return { invoiceId, refundId: await pendingRefund(invoiceId) };
}

attackActions(
  'billing',
  billing,
  {
    listInvoices: { run: listInvoices, who: viewers, good: () => ({}), changes: [] },
    findInvoice: {
      run: (actor, input: { invoiceId: unknown }) => findInvoice(actor, input.invoiceId),
      who: viewers,
      good: async () => ({ invoiceId: await add() }),
      changes: [],
      accepts: { invoiceId: madeUpId },
    },
    findOwnInvoice: {
      run: (actor, input: { invoiceId: unknown }) => findOwnInvoice(actor, input.invoiceId),
      who: ['customer'],
      good: async (actor) => ({ invoiceId: await add(60, actor as TestPerson) }),
      changes: [],
      accepts: { invoiceId: madeUpId },
    },
    addCharge: {
      run: addCharge,
      who: ['accounting'],
      good: async () => ({ invoiceId: await add(), kind: 'charge', label: 'Extra bed', amount: '750.50' }),
      changes: ['invoice_lines'],
      accepts: { label: fitsText(200), amount: (value) => value === '1.5' },
    },
    releaseRefund: {
      run: releaseRefund,
      who: ['accounting'],
      good: async () => ({ refundId: (await overpaid()).refundId, reference: 'BANK 77' }),
      changes: ['refunds'],
      accepts: { reference: fitsText(100) },
    },
  },
  [
    'addFee', 'balanceOf', 'balancesOf', 'cancelInvoice', 'dropPayment', 'expectPayment', 'lockInvoice', 'moneyBetween', 'moneyOpen',
    'moveInvoice', 'openInvoice', 'settle', 'waitingRefunds',
  ],
);

describe('what is owed', () => {
  it('starts with a down payment and a later balance', async () => {
    const invoiceId = await add(60);
    expect(await balance(invoiceId)).toMatchObject({ total: 1_000_000, owed: 1_000_000, covered: false, next: 300_000, dueOn: addDays(today(), 2) });
    await give(invoiceId, 299_999);
    // The smallest payment is one peso.
    expect(await balance(invoiceId)).toMatchObject({ covered: false, next: 100 });
    await give(invoiceId, 1);
    expect(await balance(invoiceId)).toMatchObject({ owed: 700_000, covered: true, next: 700_000, dueOn: addDays(today(), 45) });
    await give(invoiceId, 700_000);
    expect(await balance(invoiceId)).toMatchObject({ owed: 0, next: 0, dueOn: null });
  });

  it('is all of it at once when the trip is too close for two payments', async () => {
    for (const [days, down] of [[17, 1_000_000], [18, 300_000]] as const) {
      const { down_payment } = await one<{ down_payment: string }>(sql`SELECT down_payment FROM invoices WHERE id = ${await add(days)}`);
      expect(Number(down_payment), `${days} days`).toBe(down);
    }
  });

  it('can be asked for many invoices, or none', async () => {
    const ids = [await add(), await add()];
    await give(ids[0] ?? 0, 5);
    const all = await balancesOf(database(), ids);
    expect(ids.map((id) => all.get(id)?.paid)).toEqual([5, 0]);
    expect((await balancesOf(database(), [])).size).toBe(0);
    await expect(balance(999_999)).rejects.toThrow(/missing/);
  });
});

describe('money that arrives', () => {
  it('counts once, however often and by however many it is reported', async () => {
    const invoiceId = await add();
    const reference = next();
    await Promise.all([1, 2, 3].map(() => give(invoiceId, 300_000, reference)));
    expect((await outcomeOf(() => give(invoiceId, 300_000, reference))).changed).toEqual([]);
    expect((await balance(invoiceId)).paid).toBe(300_000);
    const other = await add();
    await expect(expectMoney(other, 100_000, reference)).rejects.toThrow();
    const waiting = next();
    await expectMoney(other, 100_000, waiting);
    await expect(give(invoiceId, 100_000, waiting)).rejects.toThrow(/another invoice/);
  });

  it('is expected only up to what is left', async () => {
    const invoiceId = await add();
    await expectMoney(invoiceId, 900_000);
    expect(await refusalOf(() => expectMoney(invoiceId, 100_001))).toMatch(/Up to PHP 1,000.00/);
    const both = await Promise.allSettled([expectMoney(invoiceId, 100_000), expectMoney(invoiceId, 100_000)]);
    expect(both.filter((one) => one.status === 'fulfilled')).toHaveLength(1);
    expect(await refusalOf(() => expectMoney(invoiceId, 1))).toMatch(/Nothing is left/);
    expect(await balance(invoiceId)).toMatchObject({ paid: 0, waiting: 1_000_000, owed: 1_000_000 });
  });

  it('waits in up to three parts, and one that is dropped makes room', async () => {
    const invoiceId = await add();
    const reference = next();
    await expectMoney(invoiceId, 100, reference);
    await expectMoney(invoiceId, 100);
    await expectMoney(invoiceId, 100);
    expect(await refusalOf(() => expectMoney(invoiceId, 100))).toMatch(/already being checked/);
    await change((tx) => dropPayment(tx, { invoiceId, source: 'test', reference }));
    await expectMoney(invoiceId, 100);
    expect((await balance(invoiceId)).waitingCount).toBe(3);
  });

  it('never drops money that was settled', async () => {
    const invoiceId = await add();
    const reference = next();
    await give(invoiceId, 500, reference);
    await change((tx) => dropPayment(tx, { invoiceId, source: 'test', reference }));
    expect((await balance(invoiceId)).paid).toBe(500);
  });
});

describe('money that goes back', () => {
  it('is everything above the price', async () => {
    const { invoiceId } = await overpaid();
    expect(await balance(invoiceId)).toMatchObject({ paid: 1_200_000, refunding: 200_000, owed: 0 });
  });

  it('is replaced when the price changes first', async () => {
    const accounting = await accountant();
    const { invoiceId, refundId } = await overpaid();
    await addCharge(accounting, { invoiceId, kind: 'charge', label: 'Extra bed', amount: '500' });
    expect(await refusalOf(() => releaseRefund(accounting, { refundId, reference: 'BANK 1' }))).toMatch(/released or replaced/);
    expect((await balance(invoiceId)).refunding).toBe(150_000);
    await addCharge(accounting, { invoiceId, kind: 'charge', label: 'Boat', amount: '2,000' });
    expect(await balance(invoiceId)).toMatchObject({ refunding: 0, owed: 50_000 });
  });

  it('is released once', async () => {
    const accounting = await accountant();
    const { invoiceId, refundId } = await overpaid();
    const both = await Promise.allSettled([1, 2].map(() => releaseRefund(accounting, { refundId, reference: 'BANK 2' })));
    expect(both.filter((one) => one.status === 'fulfilled')).toHaveLength(1);
    expect(await balance(invoiceId)).toMatchObject({ refunded: 200_000, refunding: 0, owed: 0 });
    expect(await refusalOf(() => releaseRefund(accounting, { refundId: 999_999, reference: 'x' }))).toMatch(/does not exist/);
  });

  it('waits for a change of the invoice that is already going on', async () => {
    const accounting = await accountant();
    const { invoiceId, refundId } = await overpaid();
    const start = performance.now();
    let took = 0;
    await whileChanging(sql`SELECT 1 FROM invoices WHERE id = ${invoiceId} FOR UPDATE`, async () => {
      await releaseRefund(accounting, { refundId, reference: 'BANK 3' });
      took = performance.now() - start;
    });
    // The other change holds the invoice for 150 milliseconds.
    expect(took).toBeGreaterThan(145);
    expect(await balance(invoiceId)).toMatchObject({ refunding: 0 });
  });

  it('follows the share when an invoice is cancelled', async () => {
    for (const [percent, paid, back] of [[100, 500_000, 500_000], [50, 500_001, 250_001], [0, 500_000, 0], [50, 0, 0], [50, 1_200_000, 700_000]] as const) {
      const invoiceId = await add();
      if (paid > 0) await give(invoiceId, paid);
      await end(invoiceId, percent);
      const after = await balance(invoiceId);
      expect(after.refunding, `${percent}% of ${paid}`).toBe(back);
      expect(after.owed).toBe(0);
    }
  });

  it('is all of it when money arrives after the invoice was cancelled', async () => {
    const invoiceId = await add();
    await end(invoiceId, 100);
    expect(await refusalOf(() => expectMoney(invoiceId, 100))).toMatch(/cancelled/);
    await give(invoiceId, 300_000);
    expect(await balance(invoiceId)).toMatchObject({ paid: 300_000, refunding: 300_000, owed: 0 });
  });
});

describe('charges and discounts', () => {
  it('never make a price below zero, also when two come at once', async () => {
    const accounting = await accountant();
    const invoiceId = await add();
    const discount = () => addCharge(accounting, { invoiceId, kind: 'discount', label: 'Sorry', amount: '6,000' });
    const both = await Promise.allSettled([discount(), discount()]);
    expect(both.filter((one) => one.status === 'fulfilled')).toHaveLength(1);
    expect((await balance(invoiceId)).total).toBe(400_000);
  });

  it('are refused on a cancelled invoice and on one that does not exist', async () => {
    const accounting = await accountant();
    const invoiceId = await add();
    await end(invoiceId, 0);
    const input = { kind: 'charge', label: 'Late', amount: '10' };
    expect(await refusalOf(() => addCharge(accounting, { ...input, invoiceId }))).toMatch(/cancelled/);
    expect(await refusalOf(() => addCharge(accounting, { ...input, invoiceId: 999_999 }))).toMatch(/does not exist/);
  });

  it('can include a fee, and a fee of nothing leaves no line', async () => {
    const invoiceId = await add();
    await change((tx) => addFee(tx, theSystem, { invoiceId, label: 'Moving the trip', amount: 50_000 }));
    expect((await outcomeOf(() => change((tx) => addFee(tx, theSystem, { invoiceId, label: 'Free', amount: 0 })))).changed).toEqual([]);
    expect((await balance(invoiceId)).total).toBe(1_050_000);
  });
});

describe('invoices', () => {
  it('get new days when the trip moves', async () => {
    const invoiceId = await add(60);
    await give(invoiceId, 300_000);
    for (const [startsIn, due] of [[100, 85], [5, 2]] as const) {
      await change((tx) => moveInvoice(tx, { invoiceId, title: 'Moved', startsOn: addDays(today(), startsIn) }));
      expect((await balance(invoiceId)).dueOn).toBe(addDays(today(), due));
    }
  });

  it('are shown to customers only when they are theirs', async () => {
    const trip = await addBooking();
    const stranger = await addPerson('customer');
    expect((await findOwnInvoice(trip.customer, trip.invoiceId))?.id).toBe(trip.invoiceId);
    expect(await findOwnInvoice(stranger, trip.invoiceId)).toBeNull();
  });

  it('are found by title, customer and state', async () => {
    const staff = await addPerson('manager');
    const trip = await addBooking();
    await pay(trip, '6,000');
    const has = async (filter: Parameters<typeof listInvoices>[1]) => (await listInvoices(staff, filter)).invoices.some(({ id }) => id === trip.invoiceId);
    expect(await has({ search: 'casey' })).toBe(true);
    expect(await has({ search: 'island' })).toBe(true);
    expect(await has({ search: 'nobody' })).toBe(false);
    expect(await has({ show: 'refunds' })).toBe(false);
    expect(await has({ show: 'cancelled' })).toBe(false);
    await end(trip.invoiceId, 100);
    expect([await has({ show: 'refunds' }), await has({ show: 'cancelled' })]).toEqual([true, true]);
  });

  it('are held one change at a time', async () => {
    const accounting = await accountant();
    const invoiceId = await add();
    const refusal = await whileChanging(sql`UPDATE invoices SET status = 'cancelled' WHERE id = ${invoiceId}`, () =>
      addCharge(accounting, { invoiceId, kind: 'charge', label: 'Late', amount: '10' }),
    );
    expect(refusal).toMatch(/cancelled/);
    expect(await rows(sql`SELECT 1 FROM invoice_lines WHERE invoice_id = ${invoiceId}`)).toHaveLength(1);
  });
});
