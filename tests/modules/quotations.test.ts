import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { cancelBooking, DAYS_KEPT, listOwnTrips, moveBooking } from '@/modules/bookings';
import { publishService } from '@/modules/catalog';
import { addCustomer } from '@/modules/customers';
import * as quotations from '@/modules/quotations';
import {
  acceptQuotation, askForCustomer, askForQuotation, declineQuotation, findOwnQuotation, findQuotation, listOwnQuotations,
  listQuotations, sendQuotation,
} from '@/modules/quotations';
import { forgetOldWishes } from '@/modules/quotations/system';
import { attackActions, fitsText, madeUpId } from '../support/attacks';
import { addTrip, comingDay, manager } from '../support/shop';
import { addPerson, daysLater, one, outcomeOf, refusalOf, rows, whileChanging, type TestPerson } from '../support/world';

let desk: Promise<TestPerson> | undefined;
const staff = () => (desk ??= addPerson('travel_staff'));
const wishes = async (inDays = 40) => ({
  serviceId: await addTrip('on_request'), startsOn: comingDay(inDays), days: '4', people: '12', wishes: 'A quiet beach\nand a cook',
});
const offer = { amount: '96,000', plan: 'Day one: the boat.\nDay two: nothing.' };
const newCustomer = async () => addCustomer(await staff(), { name: 'Benito Luna', email: '', phone: '0900 555 0142', address: '', note: '' });

// Customers ask for themselves, and staff ask for somebody without an account.
async function asked(actor: TestPerson, inDays = 40): Promise<number> {
  if (actor.role === 'customer') return askForQuotation(actor, await wishes(inDays));
  return askForCustomer(await staff(), { ...(await wishes(inDays)), customerId: await newCustomer() });
}
async function sent(actor: TestPerson, inDays = 40): Promise<number> {
  const quotationId = await asked(actor, inDays);
  await sendQuotation(await staff(), { quotationId, ...offer });
  return quotationId;
}

// What comes back with the answer of somebody who has the page open.
async function onPage(quotationId: number) {
  const { until } = await one<{ until: string | null }>(sql`SELECT valid_until AS until FROM quotations WHERE id = ${quotationId}`);
  return { quotationId, validUntil: until ? new Date(until).toISOString() : '' };
}

attackActions(
  'quotations',
  quotations,
  {
    listQuotations: { run: listQuotations, who: ['manager', 'travel_staff'], good: () => ({}), changes: [] },
    findQuotation: {
      run: (actor, input: { quotationId: unknown }) => findQuotation(actor, input.quotationId),
      who: ['manager', 'travel_staff'],
      good: async () => ({ quotationId: await asked(await staff()) }),
      changes: [],
      accepts: { quotationId: madeUpId },
    },
    listOwnQuotations: { run: listOwnQuotations, who: ['customer'], good: () => ({}), changes: [] },
    findOwnQuotation: {
      run: (actor, input: { quotationId: unknown }) => findOwnQuotation(actor, input.quotationId),
      who: ['customer'],
      good: async (actor) => ({ quotationId: await asked(actor as TestPerson) }),
      changes: [],
      accepts: { quotationId: madeUpId },
    },
    askForQuotation: {
      run: askForQuotation,
      who: ['customer'],
      good: () => wishes(),
      changes: ['quotations'],
      accepts: { wishes: fitsText(2000) },
    },
    askForCustomer: {
      run: askForCustomer,
      who: ['travel_staff'],
      good: async () => ({ ...(await wishes()), customerId: await newCustomer() }),
      changes: ['quotations'],
      accepts: { wishes: fitsText(2000) },
    },
    sendQuotation: {
      run: sendQuotation,
      who: ['travel_staff'],
      good: async () => ({ quotationId: await asked(await addPerson('customer')), ...offer }),
      changes: ['notifications', 'quotations'],
      accepts: { plan: fitsText(4000), amount: (value) => value === '1.5' },
    },
    acceptQuotation: {
      run: acceptQuotation,
      who: ['customer', 'travel_staff'],
      good: async (actor) => onPage(await sent(actor as TestPerson)),
      changes: ['bookings', 'invoice_lines', 'invoices', 'quotations'],
    },
    declineQuotation: {
      run: declineQuotation,
      who: ['travel_staff', 'customer'],
      good: async (actor) => ({ quotationId: await sent(actor as TestPerson), reason: 'The island is closed then' }),
      changes: ['quotations'],
      accepts: { reason: fitsText(300) },
    },
  },
  ['quotationsAskedBetween', 'waitingQuotations'],
);

describe('asking for a price', () => {
  it('is only for trips on request that are for sale', async () => {
    const customer = await addPerson('customer');
    const input = await wishes();
    expect(await refusalOf(async () => askForQuotation(customer, { ...input, serviceId: await addTrip('any_date') }))).toMatch(/does not need/);
    await publishService(await manager(), { serviceId: input.serviceId, published: 'no' });
    expect(await refusalOf(() => askForQuotation(customer, input))).toMatch(/does not need/);
    expect(await refusalOf(async () => askForCustomer(await staff(), { ...(await wishes()), customerId: 999_999 }))).toMatch(/does not exist/);
    for (const wrong of [{ days: '61' }, { people: '101' }, { startsOn: comingDay(0) }]) {
      await refusalOf(async () => askForQuotation(customer, { ...(await wishes()), ...wrong }));
    }
  });

  it('stops at five that wait, also when they come at once', async () => {
    const customer = await addPerson('customer');
    const input = await wishes();
    const all = await Promise.allSettled([1, 2, 3, 4, 5, 6, 7].map(() => askForQuotation(customer, input)));
    expect(all.filter(({ status }) => status === 'fulfilled')).toHaveLength(5);
    const [first] = await listOwnQuotations(customer);
    await sendQuotation(await staff(), { quotationId: first?.id, ...offer });
    await askForQuotation(customer, input);
  });
});

describe('a price', () => {
  it('becomes a booking with exactly that price and those days', async () => {
    const customer = await addPerson('customer');
    const quotationId = await sent(customer);
    const bookingId = await acceptQuotation(customer, await onPage(quotationId));
    const [trip] = await listOwnTrips(customer);
    expect(trip).toMatchObject({ id: bookingId, status: 'pending', people: 12, startsOn: comingDay(40), endsOn: comingDay(43) });
    expect(trip?.balance.total).toBe(9_600_000);
    expect(await findOwnQuotation(customer, quotationId)).toMatchObject({ state: 'accepted', bookingId });
  });

  it('is accepted once, also with a double click', async () => {
    const customer = await addPerson('customer');
    const quotationId = await sent(customer);
    const seen = await onPage(quotationId);
    const both = await Promise.allSettled([1, 2].map(() => acceptQuotation(customer, seen)));
    expect(both.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
    expect(await listOwnTrips(customer)).toHaveLength(1);
    for (const work of [
      async () => acceptQuotation(customer, await onPage(quotationId)),
      () => declineQuotation(customer, { quotationId, reason: '' }),
      async () => sendQuotation(await staff(), { quotationId, ...offer }),
    ]) {
      expect(await refusalOf(work)).toMatch(/already accepted/);
    }
  });

  it('is accepted only as it was on the page', async () => {
    const customer = await addPerson('customer');
    const quotationId = await sent(customer);
    for (const other of [{ ...offer, amount: '196,000' }, { ...offer, amount: '196,000', plan: 'Two days on the bus' }]) {
      const seen = await onPage(quotationId);
      // Two prices that are sent within the same moment would have the same end.
      await new Promise((done) => setTimeout(done, 5));
      await sendQuotation(await staff(), { quotationId, ...other });
      const { refusal, changed } = await outcomeOf(() => acceptQuotation(customer, seen));
      expect(refusal).toMatch(/sent this price again/);
      expect(changed).toEqual([]);
    }
    await acceptQuotation(customer, await onPage(quotationId));
    expect((await listOwnTrips(customer))[0]?.balance.total).toBe(19_600_000);
  });

  it('is good for seven days, and sending it again starts them anew', async () => {
    const customer = await addPerson('customer');
    const quotationId = await sent(customer);
    await daysLater(7, async () => {
      expect(await findOwnQuotation(customer, quotationId)).toMatchObject({ state: 'expired' });
      const { refusal, changed } = await outcomeOf(async () => acceptQuotation(customer, await onPage(quotationId)));
      expect(refusal).toMatch(/no longer valid/);
      expect(changed).toEqual([]);
      const has = async (state: string) => (await listQuotations(await staff(), { state })).quotations.some(({ id }) => id === quotationId);
      expect([await has('expired'), await has('sent'), await has('king')]).toEqual([true, false, false]);
      await sendQuotation(await staff(), { quotationId, ...offer, amount: '90,000' });
      expect([await has('expired'), await has('sent')]).toEqual([false, true]);
      await acceptQuotation(customer, await onPage(quotationId));
    });
    expect((await listOwnTrips(customer))[0]?.balance.total).toBe(9_000_000);
  });

  it('is not accepted before it exists, or after the first day', async () => {
    const customer = await addPerson('customer');
    const waiting = await asked(customer);
    expect(await refusalOf(async () => acceptQuotation(customer, await onPage(waiting)))).toMatch(/no price yet/);
    const soon = await sent(customer, 3);
    await daysLater(3, async () => {
      expect(await refusalOf(async () => acceptQuotation(customer, await onPage(soon)))).toMatch(/has passed/);
      expect(await refusalOf(async () => sendQuotation(await staff(), { quotationId: soon, ...offer }))).toMatch(/has passed/);
    });
  });

  it('belongs to one customer', async () => {
    const quotationId = await sent(await addPerson('customer'));
    const stranger = await addPerson('customer');
    expect(await findOwnQuotation(stranger, quotationId)).toBeNull();
    expect(await listOwnQuotations(stranger)).toEqual([]);
    for (const work of [async () => acceptQuotation(stranger, await onPage(quotationId)), () => declineQuotation(stranger, { quotationId, reason: '' })]) {
      const { refusal, changed } = await outcomeOf<unknown>(work);
      expect(refusal).toMatch(/does not exist/);
      expect(changed).toEqual([]);
    }
  });

  it('is never accepted by staff for somebody with an account', async () => {
    const quotationId = await sent(await addPerson('customer'));
    expect(await refusalOf(async () => acceptQuotation(await staff(), await onPage(quotationId)))).toMatch(/has an account/);
  });

  it('is accepted by staff while the account of the customer is closed', async () => {
    const customer = await addPerson('customer');
    const quotationId = await sent(customer);
    await rows(sql`UPDATE accounts SET status = 'inactive' WHERE id = ${customer.accountId}`);
    await acceptQuotation(await staff(), await onPage(quotationId));
    expect(await listOwnTrips(customer)).toHaveLength(1);
  });

  it('is declined by staff only with a reason, and by the customer also without', async () => {
    const customer = await addPerson('customer');
    const [first, second] = [await asked(customer), await sent(customer)];
    expect(await refusalOf(async () => declineQuotation(await staff(), { quotationId: first, reason: '' }))).toMatch(/Say why/);
    await declineQuotation(await staff(), { quotationId: first, reason: 'No boats in June' });
    await declineQuotation(customer, { quotationId: second, reason: '' });
    expect((await listOwnQuotations(customer)).map(({ state }) => state)).toEqual(['declined', 'declined']);
  });

  it('is found by the name of the customer', async () => {
    const quotationId = await asked(await addPerson('customer'));
    const has = async (search: string) => (await listQuotations(await staff(), { search })).quotations.some(({ id }) => id === quotationId);
    expect([await has('casey'), await has('nobody')]).toEqual([true, false]);
  });

  it('is decided with what is true after a change that is going on', async () => {
    const customer = await addPerson('customer');
    const quotationId = await sent(customer);
    const refusal = await whileChanging(sql`UPDATE quotations SET status = 'declined', declined_at = now() WHERE id = ${quotationId}`, async () => acceptQuotation(customer, await onPage(quotationId)));
    expect(refusal).toMatch(/already declined/);
    expect(await one(sql`SELECT count(*)::int AS total FROM bookings WHERE customer_id = ${customer.customerId}`)).toEqual({ total: 0 });
  });
});

describe('what people wrote', () => {
  // The trips of the other tests are over as well by then, so they are cleared first.
  const clear = () => daysLater(5000, forgetOldWishes);
  const words = async (id: number) => one(sql`SELECT wishes, decline_reason AS reason, plan FROM quotations WHERE id = ${id}`);
  const all = { wishes: 'A quiet beach\nand a cook', reason: null, plan: offer.plan };
  const LAST = 43 + DAYS_KEPT;

  it('is deleted some time after the last day, and nothing else is', async () => {
    await clear();
    const customer = await addPerson('customer');
    const waiting = await asked(customer);
    const accepted = await sent(customer);
    await acceptQuotation(customer, await onPage(accepted));
    expect(await daysLater(LAST - 1, () => outcomeOf(forgetOldWishes))).toMatchObject({ result: 0, changed: [] });
    expect(await words(accepted)).toEqual(all);
    expect(await daysLater(LAST, () => outcomeOf(forgetOldWishes))).toMatchObject({ result: 2, changed: ['audit_entries', 'audit_tip', 'quotations'] });
    expect([await words(accepted), await words(waiting)]).toEqual([{ ...all, wishes: null }, { wishes: null, reason: null, plan: null }]);
    expect(await daysLater(LAST, () => outcomeOf(forgetOldWishes))).toMatchObject({ result: 0, changed: [] });
    expect((await findOwnQuotation(customer, accepted))?.amount).toBe(9_600_000);
  });

  it('is deleted earlier when the price was declined', async () => {
    await clear();
    const customer = await addPerson('customer');
    const [declined, open] = [await sent(customer, 300), await sent(customer, 300)];
    await declineQuotation(customer, { quotationId: declined, reason: 'My knee has to be operated' });
    expect(await daysLater(DAYS_KEPT - 1, forgetOldWishes)).toBe(0);
    expect(await daysLater(DAYS_KEPT, forgetOldWishes)).toBe(1);
    expect([await words(declined), await words(open)]).toEqual([{ ...all, wishes: null }, all]);
  });

  it('follows a trip that was moved or cancelled', async () => {
    await clear();
    const customer = await addPerson('customer');
    const accept = async () => {
      const quotationId = await sent(customer);
      return { quotationId, bookingId: await acceptQuotation(customer, await onPage(quotationId)) };
    };
    const [moved, cancelled] = [await accept(), await accept()];
    await moveBooking(await staff(), { bookingId: moved.bookingId, departureId: '', startsOn: comingDay(100), fee: '' });
    await cancelBooking(await staff(), { bookingId: cancelled.bookingId, by: 'customer', reason: 'Changed plans' });
    expect(await daysLater(DAYS_KEPT, forgetOldWishes)).toBe(1);
    expect((await words(cancelled.quotationId)).wishes).toBeNull();
    expect(await daysLater(LAST, forgetOldWishes)).toBe(0);
    expect(await daysLater(103 + DAYS_KEPT, forgetOldWishes)).toBe(1);
    expect((await words(moved.quotationId)).wishes).toBeNull();
  });

  it('can be missing when an old request gets a price after all', async () => {
    await clear();
    const customer = await addPerson('customer');
    const quotationId = await sent(customer, 300);
    await rows(sql`UPDATE quotations SET wishes = NULL WHERE id = ${quotationId}`);
    const bookingId = await acceptQuotation(customer, await onPage(quotationId));
    expect(await one(sql`SELECT note FROM bookings WHERE id = ${bookingId}`)).toEqual({ note: null });
  });
});
