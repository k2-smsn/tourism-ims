import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { theSystem } from '@/modules/audit';
import { balanceOf } from '@/modules/billing';
import * as bookings from '@/modules/bookings';
import {
  answerRequest, bookForCustomer, bookingsByIds, bookingsOfDepartures, bookTrip, cancelBooking, cancelOwnTrip, confirmBooking,
  DAYS_KEPT, findBooking, findOwnTrip, listBookings, listOwnTrips, moveBooking, requestChange,
  waitingRequests,
} from '@/modules/bookings';
import { forgetOldNotes, releaseUnpaidBookings } from '@/modules/bookings/system';
import { editService, publishService } from '@/modules/catalog';
import { cancelDeparture, completeDeparture } from '@/modules/departures';
import { completeOrder, onBookingCancelled, skipTask } from '@/modules/orders';
import { checkProof } from '@/modules/payment-proofs';
import { change, database } from '@/platform/database';
import { attackActions, fitsText, madeUpId } from '../support/attacks';
import { addBooking, addOrder, addTour, addTrip, comingDay, manager, pay, sendPayment, serviceDetails, statusOf } from '../support/shop';
import { addPerson, daysLater, one, outcomeOf, refusalOf, rows, whileChanging, type TestPerson } from '../support/world';

let desk: Promise<TestPerson> | undefined;
const staff = () => (desk ??= addPerson('travel_staff'));
const wishes = async () => ({ serviceId: await addTrip('any_date'), price: '1000000', departureId: '', startsOn: comingDay(40), people: '2', note: 'A window seat' });
const seatsOf = async (departureId: number) => Number((await one<{ seats_taken: number }>(sql`SELECT seats_taken FROM departures WHERE id = ${departureId}`)).seats_taken);
const balance = async (bookingId: number) => balanceOf(database(), (await bookingsByIds(database(), [bookingId])).get(bookingId)?.invoiceId ?? 0);
const requestOf = async (bookingId: number) => Number((await one<{ id: string }>(sql`SELECT max(id) AS id FROM change_requests WHERE booking_id = ${bookingId}`)).id);
const otherDay = async (departureId: number, inDays = 70) => {
  const { service_id } = await one<{ service_id: string }>(sql`SELECT service_id FROM departures WHERE id = ${departureId}`);
  return addTour({ serviceId: Number(service_id), inDays });
};
const paidTrip = async (options: Parameters<typeof addBooking>[0] = {}) => {
  const trip = await addBooking(options);
  await pay(trip, '20,000');
  return trip;
};
async function asked(kind: 'move' | 'cancel') {
  const trip = await paidTrip();
  const departureId = kind === 'move' ? await otherDay(trip.departureId) : '';
  await requestChange(trip.customer, { bookingId: trip.bookingId, kind, departureId, startsOn: '', reason: 'A new job' });
  return { ...trip, requestId: await requestOf(trip.bookingId) };
}
const AUDIT = ['audit_entries', 'audit_tip'];
const cancelled = { reason: 'Changed plans', by: 'customer' };

attackActions(
  'bookings',
  bookings,
  {
    listBookings: { run: listBookings, who: ['manager', 'travel_staff'], good: () => ({}), changes: [] },
    findBooking: {
      run: (actor, input: { bookingId: unknown }) => findBooking(actor, input.bookingId),
      who: ['manager', 'travel_staff'],
      good: async () => ({ bookingId: (await addBooking()).bookingId }),
      changes: [],
      accepts: { bookingId: madeUpId },
    },
    listOwnTrips: { run: listOwnTrips, who: ['customer'], good: () => ({}), changes: [] },
    findOwnTrip: {
      run: (actor, input: { bookingId: unknown }) => findOwnTrip(actor, input.bookingId),
      who: ['customer'],
      good: async (actor) => ({ bookingId: (await addBooking({ customer: actor as TestPerson })).bookingId }),
      changes: [],
      accepts: { bookingId: madeUpId },
    },
    bookTrip: {
      run: bookTrip,
      who: ['customer'],
      good: wishes,
      changes: ['bookings', 'invoice_lines', 'invoices'],
      optional: ['note'],
      // A trip on any day ignores a departure, because it has none.
      accepts: { note: fitsText(1000), departureId: () => true },
    },
    bookForCustomer: {
      run: bookForCustomer,
      who: ['travel_staff'],
      good: async () => ({ ...(await wishes()), customerId: (await addPerson('customer')).customerId }),
      changes: ['bookings', 'invoice_lines', 'invoices'],
      optional: ['note'],
      accepts: { note: fitsText(1000), departureId: () => true },
    },
    cancelOwnTrip: {
      run: cancelOwnTrip,
      who: ['customer'],
      good: async (actor) => ({ bookingId: (await addBooking({ customer: actor as TestPerson })).bookingId }),
      changes: ['bookings', 'departures', 'invoice_lines', 'invoices'],
    },
    requestChange: {
      run: requestChange,
      who: ['customer'],
      good: async (actor) => {
        const trip = await addBooking({ customer: actor as TestPerson });
        return { bookingId: trip.bookingId, kind: 'move', departureId: await otherDay(trip.departureId), startsOn: '', reason: 'A new job' };
      },
      changes: ['change_requests'],
      accepts: { reason: fitsText(300), startsOn: () => true },
    },
    confirmBooking: {
      run: confirmBooking,
      who: ['travel_staff'],
      good: async () => ({ bookingId: (await addBooking()).bookingId, reason: 'Pays on arrival' }),
      changes: ['bookings', 'notifications', 'service_orders'],
      accepts: { reason: fitsText(300) },
    },
    moveBooking: {
      run: moveBooking,
      who: ['travel_staff'],
      good: async () => {
        const trip = await addBooking();
        return { bookingId: trip.bookingId, departureId: await otherDay(trip.departureId), startsOn: '', fee: 'yes' };
      },
      changes: ['bookings', 'departures', 'invoice_lines', 'invoices', 'notifications'],
      optional: ['fee'],
      accepts: { startsOn: () => true },
    },
    cancelBooking: {
      run: cancelBooking,
      who: ['travel_staff'],
      good: async () => ({ bookingId: (await addBooking()).bookingId, ...cancelled }),
      changes: ['bookings', 'departures', 'invoice_lines', 'invoices', 'notifications'],
      accepts: { reason: fitsText(300) },
    },
    answerRequest: {
      run: answerRequest,
      who: ['travel_staff'],
      good: async () => ({ requestId: (await asked('cancel')).requestId, decision: 'approved', answer: 'Done', fee: '' }),
      changes: ['bookings', 'change_requests', 'departures', 'invoice_lines', 'invoices', 'notifications', 'refunds', 'service_orders'],
      optional: ['answer', 'fee'],
      accepts: { answer: fitsText(300) },
    },
  },
  [
    'bookingOfInvoice', 'bookingsByIds', 'bookingsMadeBetween', 'bookingsOfDepartures', 'comingBookings', 'createBooking', 'lastDayToForget',
    'lockBooking', 'ofTripOverBy',
    'onDepartureCancelled', 'onInvoiceChanged', 'isActive', 'onOrderCompleted', 'requireActive', 'waitingRequests',
  ],
);

describe('booking a trip', () => {
  it('takes the price and the days from the service, whatever is sent along', async () => {
    const customer = await addPerson('customer');
    const input = { ...(await wishes()), amount: 1, total: '1', customerId: 1, status: 'confirmed', endsOn: comingDay(400) };
    const booking = (await findOwnTrip(customer, await bookTrip(customer, input)))?.booking;
    expect(booking).toMatchObject({ customerId: customer.customerId, status: 'pending', startsOn: comingDay(40), endsOn: comingDay(43) });
    expect(booking?.balance.total).toBe(2_000_000);
  });

  it('is agreed at the price that was on the page', async () => {
    const [customer, office] = [await addPerson('customer'), await staff()];
    const details = serviceDetails('any_date');
    const seen = { ...(await wishes()), serviceId: await addTrip('any_date', details) };
    await editService(await manager(), { ...details, serviceId: seen.serviceId, price: '99,000' });
    for (const book of [() => bookTrip(customer, seen), () => bookForCustomer(office, { ...seen, customerId: customer.customerId })]) {
      const { refusal, changed } = await outcomeOf(book);
      expect(refusal).toMatch(/now costs PHP 99,000.00 for each person/);
      expect(changed).toEqual([]);
    }
    const bookingId = await bookTrip(customer, { ...seen, price: '9900000' });
    expect((await balance(bookingId)).total).toBe(19_800_000);
  });

  it('is only for published trips with a price, on a departure of that trip', async () => {
    const customer = await addPerson('customer');
    const good = await wishes();
    await publishService(await manager(), { serviceId: good.serviceId, published: 'no' });
    expect(await refusalOf(() => bookTrip(customer, good))).toMatch(/cannot be booked/);
    expect(await refusalOf(async () => bookTrip(customer, { ...good, serviceId: await addTrip('on_request') }))).toMatch(/quotation/);
    const tour = await addTrip();
    expect(await refusalOf(async () => bookTrip(customer, { ...good, serviceId: tour, departureId: await addTour() }))).toMatch(/another tour/);
    expect(await refusalOf(() => bookTrip(customer, { ...good, serviceId: tour, departureId: '' }))).toMatch(/departure/);
    for (const people of ['0', '51', '-1', '2.5']) await refusalOf(() => bookTrip(customer, { ...good, people }));
    for (const days of [0, -5, 731]) await refusalOf(() => bookTrip(customer, { ...good, startsOn: comingDay(days) }));
  });

  it('gives the last seats to one of two people', async () => {
    const departureId = await addTour({ seats: 3 });
    const people = [await addPerson('customer'), await addPerson('customer')];
    const both = await Promise.allSettled(people.map((customer) => addBooking({ customer, departureId })));
    expect(both.filter((one) => one.status === 'fulfilled')).toHaveLength(1);
    expect(await seatsOf(departureId)).toBe(2);
  });

  it('stops at three unpaid trips, also when they are sent at once', async () => {
    const customer = await addPerson('customer');
    const input = await wishes();
    const all = await Promise.allSettled([1, 2, 3, 4, 5].map(() => bookTrip(customer, input)));
    expect(all.filter((one) => one.status === 'fulfilled')).toHaveLength(3);
    const [first] = await listOwnTrips(customer);
    await cancelOwnTrip(customer, { bookingId: first?.id });
    await bookTrip(customer, input);
  });

  it('refuses a customer who does not exist', async () => {
    expect(await refusalOf(async () => bookForCustomer(await staff(), { ...(await wishes()), customerId: 999_999 }))).toMatch(/does not exist/);
  });
});

describe('a booking', () => {
  it('is confirmed by the down payment, and never twice', async () => {
    const trip = await addBooking();
    await pay(trip, '5,999.99');
    expect(await statusOf(trip.bookingId)).toBe('pending');
    await pay(trip, '1');
    expect(await statusOf(trip.bookingId)).toBe('confirmed');
    expect(await refusalOf(async () => confirmBooking(await staff(), { bookingId: trip.bookingId, reason: 'Again' }))).toMatch(/already confirmed/);
    await pay(trip, '1,000');
    expect(await rows(sql`SELECT 1 FROM audit_entries WHERE action = 'Confirm booking' AND subject_id = ${trip.bookingId}`)).toHaveLength(1);
  });

  it('is seen and changed only by its own customer', async () => {
    const trip = await addBooking();
    const stranger = await addPerson('customer');
    expect(await findOwnTrip(stranger, trip.bookingId)).toBeNull();
    expect(await listOwnTrips(stranger)).toEqual([]);
    for (const work of [
      () => cancelOwnTrip(stranger, { bookingId: trip.bookingId }),
      () => requestChange(stranger, { bookingId: trip.bookingId, kind: 'cancel', departureId: '', startsOn: '', reason: 'Mine now' }),
    ]) {
      const { refusal, changed } = await outcomeOf(work);
      expect(refusal).toMatch(/does not exist/);
      expect(changed).toEqual([]);
    }
  });

  it('that is over or cancelled is never changed again', async () => {
    const trip = await addBooking();
    const desk = await staff();
    await cancelOwnTrip(trip.customer, { bookingId: trip.bookingId });
    const { bookingId } = trip;
    for (const work of [
      () => cancelOwnTrip(trip.customer, { bookingId }),
      () => requestChange(trip.customer, { bookingId, kind: 'cancel', departureId: '', startsOn: '', reason: 'Again' }),
      () => confirmBooking(desk, { bookingId, reason: 'Again' }),
      async () => moveBooking(desk, { bookingId, departureId: await otherDay(trip.departureId, 71), startsOn: '', fee: '' }),
      () => cancelBooking(desk, { bookingId, ...cancelled }),
    ]) {
      expect(await refusalOf(work)).toMatch(/is (already )?cancelled/);
    }
    expect(await seatsOf(trip.departureId)).toBe(0);
  });

  it('that is completed stays completed, and its open request is closed with an answer', async () => {
    const desk = await staff();
    const trip = await addOrder(desk, { inDays: 5 });
    const { bookingId, orderId, customer } = trip;
    await requestChange(customer, { bookingId, kind: 'cancel', departureId: '', startsOn: '', reason: 'Ill' });
    const requestId = await requestOf(bookingId);
    const waiting = await waitingRequests(database());
    for (const taskId of trip.taskIds) await skipTask(desk, { taskId, reason: 'Not needed' });
    await daysLater(20, async () => {
      await completeDeparture(await manager(), { departureId: trip.departureId });
      const { changed } = await outcomeOf(() => completeOrder(desk, { orderId }));
      expect(changed).toEqual([...AUDIT, 'bookings', 'change_requests', 'service_orders']);
      expect(await waitingRequests(database())).toBe(waiting - 1);
      expect((await findOwnTrip(customer, bookingId))?.requests[0]).toMatchObject({ status: 'rejected', answer: 'The trip was over before the office answered.' });

      // A request from before that rule is still open, and somebody has an old page with it.
      await rows(sql`UPDATE change_requests SET status = 'pending', answer = NULL WHERE id = ${requestId}`);
      for (const work of [
        () => answerRequest(desk, { requestId, decision: 'approved', answer: '', fee: '' }),
        () => answerRequest(desk, { requestId, decision: 'rejected', answer: 'Too late', fee: '' }),
        () => cancelBooking(desk, { bookingId, ...cancelled }),
        () => cancelOwnTrip(customer, { bookingId }),
        () => requestChange(customer, { bookingId, kind: 'cancel', departureId: '', startsOn: '', reason: 'Again' }),
      ]) {
        const outcome = await outcomeOf(work);
        expect(outcome.refusal).toMatch(/is completed/);
        expect(outcome.changed).toEqual([]);
      }
      // Finished work stays finished, whoever says that the trip was cancelled.
      await change((tx) => onBookingCancelled(tx, theSystem, { bookingId }));
    });
    const { status } = await one<{ status: string }>(sql`SELECT status FROM service_orders WHERE id = ${orderId}`);
    expect([await statusOf(bookingId), status, await seatsOf(trip.departureId)]).toEqual(['completed', 'completed', 2]);
  });

  it('is found by number, name and state', async () => {
    const trip = await asked('cancel');
    const desk = await staff();
    const has = async (filter: Parameters<typeof listBookings>[1]) => (await listBookings(desk, filter)).bookings.some(({ id }) => id === trip.bookingId);
    expect(await has({ search: String(trip.bookingId) })).toBe(true);
    expect(await has({ search: 'casey' })).toBe(true);
    expect(await has({ status: 'requests' })).toBe(true);
    expect(await has({ status: 'pending' })).toBe(false);
    expect(await has({ status: 'king' })).toBe(false);
    expect((await bookingsOfDepartures(database(), [trip.departureId])).map(({ id }) => id)).toEqual([trip.bookingId]);
    expect(await bookingsOfDepartures(database(), [])).toEqual([]);
    expect((await bookingsByIds(database(), [])).size).toBe(0);
  });
});

describe('cancelling', () => {
  it('gives back what the days before travel allow', async () => {
    const desk = await staff();
    for (const [inDays, by, back] of [[30, 'customer', 2_000_000], [29, 'customer', 1_000_000], [15, 'customer', 1_000_000], [14, 'customer', 0], [2, 'agency', 2_000_000]] as const) {
      const trip = await paidTrip({ inDays });
      await cancelBooking(desk, { bookingId: trip.bookingId, by, reason: 'Changed plans' });
      expect((await balance(trip.bookingId)).refunding, `${by} ${inDays} days before`).toBe(back);
      expect(await seatsOf(trip.departureId)).toBe(0);
    }
  });

  it('waits while a payment is being checked', async () => {
    const trip = await addBooking();
    await sendPayment(trip, '6,000');
    const desk = await staff();
    expect(await refusalOf(() => cancelOwnTrip(trip.customer, { bookingId: trip.bookingId }))).toMatch(/being checked/);
    expect(await refusalOf(() => cancelBooking(desk, { bookingId: trip.bookingId, ...cancelled }))).toMatch(/being checked/);
  });

  it('needs an answer from staff once something was paid', async () => {
    const trip = await addBooking();
    await pay(trip, '100');
    expect(await refusalOf(() => cancelOwnTrip(trip.customer, { bookingId: trip.bookingId }))).toMatch(/Send a request/);
    const confirmed = await addBooking();
    await confirmBooking(await staff(), { bookingId: confirmed.bookingId, reason: 'Trusted' });
    expect(await refusalOf(() => cancelOwnTrip(confirmed.customer, { bookingId: confirmed.bookingId }))).toMatch(/Send a request/);
  });

  it('of a departure cancels every booking on it and returns all the money', async () => {
    const departureId = await addTour({ inDays: 5 });
    const trips = [await paidTrip({ departureId }), await addBooking({ departureId }), await addBooking({ departureId })];
    const waiting = trips[2];
    if (waiting) await sendPayment(waiting, '20,000');
    await cancelOwnTrip(trips[1]?.customer as TestPerson, { bookingId: trips[1]?.bookingId });
    await cancelDeparture(await manager(), { departureId, reason: 'Storm warning' });
    for (const { bookingId } of trips) expect(await statusOf(bookingId)).toBe('cancelled');
    expect((await balance(trips[0]?.bookingId ?? 0)).refunding).toBe(2_000_000);
    expect(await seatsOf(departureId)).toBe(0);
    // The payment that was waiting is still checked, and then all of it goes back.
    const { id } = await one<{ id: string }>(sql`SELECT id FROM payment_proofs WHERE invoice_id = ${waiting?.invoiceId}`);
    await checkProof(await addPerson('accounting'), { proofId: id, decision: 'verified', reason: '' });
    expect(await balance(waiting?.bookingId ?? 0)).toMatchObject({ refunding: 2_000_000, owed: 0 });
    expect(await statusOf(waiting?.bookingId ?? 0)).toBe('cancelled');
  });
});

describe('moving', () => {
  it('takes the seats, the days and the payments with it', async () => {
    const trip = await addBooking();
    await pay(trip, '6,000');
    const next = await otherDay(trip.departureId, 90);
    await moveBooking(await staff(), { bookingId: trip.bookingId, departureId: next, startsOn: '', fee: 'yes' });
    expect([await seatsOf(trip.departureId), await seatsOf(next)]).toEqual([0, 2]);
    const booking = (await findBooking(await staff(), trip.bookingId))?.booking;
    expect(booking).toMatchObject({ startsOn: comingDay(90), endsOn: comingDay(93), movedFrom: comingDay(60), status: 'confirmed' });
    expect(booking?.balance).toMatchObject({ total: 2_050_000, dueOn: comingDay(75) });
  });

  it('works for a trip on any day, and keeps its length', async () => {
    const customer = await addPerson('customer');
    const bookingId = await bookTrip(customer, await wishes());
    const desk = await staff();
    await moveBooking(desk, { bookingId, departureId: '', startsOn: comingDay(50), fee: '' });
    expect((await findOwnTrip(customer, bookingId))?.booking).toMatchObject({ startsOn: comingDay(50), endsOn: comingDay(53) });
    expect((await balance(bookingId)).total).toBe(2_000_000);
    expect(await refusalOf(() => moveBooking(desk, { bookingId, departureId: '', startsOn: comingDay(50), fee: '' }))).toMatch(/already starts/);
    await daysLater(50, async () => {
      expect(await refusalOf(() => moveBooking(desk, { bookingId, departureId: '', startsOn: comingDay(9), fee: '' }))).toMatch(/already started/);
    });
  });

  it('never leaves a trip without seats', async () => {
    const trip = await addBooking();
    const desk = await staff();
    const { bookingId } = trip;
    const small = await addTour({ serviceId: Number((await one<{ service_id: string }>(sql`SELECT service_id FROM bookings WHERE id = ${bookingId}`)).service_id), inDays: 80, seats: 1 });
    expect(await refusalOf(() => moveBooking(desk, { bookingId, departureId: small, startsOn: '', fee: '' }))).toMatch(/Only 1 seats/);
    expect(await refusalOf(() => moveBooking(desk, { bookingId, departureId: trip.departureId, startsOn: '', fee: '' }))).toMatch(/already on this departure/);
    expect(await refusalOf(async () => moveBooking(desk, { bookingId, departureId: await addTour(), startsOn: '', fee: '' }))).toMatch(/another tour/);
    expect(await refusalOf(() => moveBooking(desk, { bookingId: 999_999, departureId: small, startsOn: '', fee: '' }))).toMatch(/does not exist/);
    expect(await seatsOf(trip.departureId)).toBe(2);
  });
});

describe('requests of customers', () => {
  it('to move are done when they are approved', async () => {
    const trip = await asked('move');
    const desk = await staff();
    await answerRequest(desk, { requestId: trip.requestId, decision: 'approved', answer: '', fee: 'yes' });
    expect((await findOwnTrip(trip.customer, trip.bookingId))?.booking).toMatchObject({ startsOn: comingDay(70) });
    expect((await balance(trip.bookingId)).owed).toBe(50_000);
    expect(await refusalOf(() => answerRequest(desk, { requestId: trip.requestId, decision: 'approved', answer: '', fee: '' }))).toMatch(/already answered/);
    expect(await refusalOf(() => answerRequest(desk, { requestId: 999_999, decision: 'approved', answer: '', fee: '' }))).toMatch(/does not exist/);
  });

  it('to move a trip on any day are done too', async () => {
    const customer = await addPerson('customer');
    const bookingId = await bookTrip(customer, await wishes());
    const input = { bookingId, kind: 'move', departureId: '', startsOn: comingDay(55), reason: 'A new job' };
    await requestChange(customer, input);
    const requestId = await requestOf(bookingId);
    const desk = await staff();
    await daysLater(60, async () => {
      expect(await refusalOf(() => answerRequest(desk, { requestId, decision: 'approved', answer: '', fee: '' }))).toMatch(/already started/);
    });
    await answerRequest(desk, { requestId, decision: 'approved', answer: '', fee: '' });
    expect((await findOwnTrip(customer, bookingId))?.booking.startsOn).toBe(comingDay(55));
  });

  it('to move to a day that has passed in the meantime are refused', async () => {
    const customer = await addPerson('customer');
    const bookingId = await bookTrip(customer, await wishes());
    await requestChange(customer, { bookingId, kind: 'move', departureId: '', startsOn: comingDay(20), reason: 'We can go sooner' });
    const requestId = await requestOf(bookingId);
    const desk = await staff();
    await daysLater(20, async () => {
      const { refusal, changed } = await outcomeOf(() => answerRequest(desk, { requestId, decision: 'approved', answer: '', fee: '' }));
      expect(refusal).toMatch(/from tomorrow on/);
      expect(changed).toEqual([]);
    });
  });

  it('are refused with a reason, and nothing else happens', async () => {
    const trip = await asked('cancel');
    const desk = await staff();
    expect(await refusalOf(() => answerRequest(desk, { requestId: trip.requestId, decision: 'rejected', answer: '', fee: '' }))).toMatch(/Say why/);
    const { changed } = await outcomeOf(() => answerRequest(desk, { requestId: trip.requestId, decision: 'rejected', answer: 'The boat is paid', fee: 'yes' }));
    expect(changed).toEqual([...AUDIT, 'change_requests', 'notifications']);
    expect(await statusOf(trip.bookingId)).toBe('confirmed');
  });

  it('wait one at a time, for a departure of the same tour', async () => {
    const trip = await asked('cancel');
    const input = { bookingId: trip.bookingId, kind: 'cancel', departureId: '', startsOn: '', reason: 'Again' };
    expect(await refusalOf(() => requestChange(trip.customer, input))).toMatch(/already waiting/);
    const other = await addBooking();
    const move = { ...input, bookingId: other.bookingId, kind: 'move' };
    expect(await refusalOf(async () => requestChange(other.customer, { ...move, departureId: await addTour() }))).toMatch(/same tour/);
    expect(await refusalOf(() => requestChange(other.customer, { ...move, departureId: 999_999 }))).toMatch(/same tour/);
  });

  it('are closed when the trip is cancelled another way, and not done while a payment is checked', async () => {
    const trip = await asked('cancel');
    const desk = await staff();
    await cancelBooking(desk, { bookingId: trip.bookingId, by: 'agency', reason: 'Storm' });
    expect(await refusalOf(() => answerRequest(desk, { requestId: trip.requestId, decision: 'approved', answer: '', fee: '' }))).toMatch(/already answered/);

    const other = await addBooking();
    await pay(other, '6,000');
    await requestChange(other.customer, { bookingId: other.bookingId, kind: 'cancel', departureId: '', startsOn: '', reason: 'Ill' });
    await sendPayment(other, '1,000');
    const requestId = await requestOf(other.bookingId);
    expect(await refusalOf(() => answerRequest(desk, { requestId, decision: 'approved', answer: '', fee: '' }))).toMatch(/being checked/);
  });
});

describe('seats without a payment', () => {
  it('are given back after the hold, and a booking with money stays', async () => {
    const [unpaid, waiting, paid] = [await addBooking(), await addBooking(), await addBooking()];
    await sendPayment(waiting, '6,000');
    await pay(paid, '1');
    await daysLater(1, async () => void (await releaseUnpaidBookings()));
    expect(await statusOf(unpaid.bookingId)).toBe('pending');
    await daysLater(3, async () => {
      expect(await releaseUnpaidBookings()).toBeGreaterThan(0);
      expect(await releaseUnpaidBookings()).toBe(0);
    });
    expect([await statusOf(unpaid.bookingId), await statusOf(waiting.bookingId), await statusOf(paid.bookingId)]).toEqual(['cancelled', 'pending', 'pending']);
    expect(await seatsOf(unpaid.departureId)).toBe(0);
  });
});

describe('two changes at the same moment', () => {
  it('are decided with what is true after the first one', async () => {
    const desk = await staff();
    const trip = await addBooking();
    const { bookingId } = trip;
    const stop = sql`UPDATE bookings SET status = 'cancelled', cancel_reason = 'Other', cancelled_at = now() WHERE id = ${bookingId}`;
    expect(await whileChanging(stop, () => confirmBooking(desk, { bookingId, reason: 'Trusted' }))).toMatch(/cancelled/);

    const moved = await addBooking();
    const next = await otherDay(moved.departureId, 75);
    const refusal = await whileChanging(sql`UPDATE bookings SET departure_id = ${next} WHERE id = ${moved.bookingId}`, () =>
      cancelBooking(desk, { bookingId: moved.bookingId, ...cancelled }),
    );
    expect(refusal).toMatch(/just moved/);

    const paying = await addBooking();
    const proofId = await sendPayment(paying, '6,000');
    const accounting = await addPerson('accounting');
    await whileChanging(sql`UPDATE bookings SET status = 'cancelled', cancel_reason = 'Other', cancelled_at = now() WHERE id = ${paying.bookingId}`, () =>
      checkProof(accounting, { proofId, decision: 'verified', reason: '' }),
    );
    expect(await statusOf(paying.bookingId)).toBe('cancelled');
  });
});

describe('what people wrote about a trip', () => {
  // The trips of the other tests are over as well by then, so they are cleared first.
  const clear = () => daysLater(5000, forgetOldNotes);
  const noteOf = async (bookingId: number) => (await one<{ note: string | null }>(sql`SELECT note FROM bookings WHERE id = ${bookingId}`)).note;
  const PRIVATE = 'My mother is in hospital';

  it('is deleted some time after the trip, and nothing else is', async () => {
    await clear();
    const customer = await addPerson('customer');
    const bookingId = await bookTrip(customer, await wishes());
    const early = await daysLater(43 + DAYS_KEPT - 1, () => outcomeOf(forgetOldNotes));
    expect(early).toMatchObject({ result: 0, changed: [] });
    expect(await noteOf(bookingId)).toBe('A window seat');
    expect(await daysLater(43 + DAYS_KEPT, () => outcomeOf(forgetOldNotes))).toMatchObject({ result: 1, changed: [...AUDIT, 'bookings'] });
    expect((await findOwnTrip(customer, bookingId))?.booking).toMatchObject({ note: null, people: 2, startsOn: comingDay(40) });
    expect(await daysLater(43 + DAYS_KEPT, () => outcomeOf(forgetOldNotes))).toMatchObject({ result: 0, changed: [] });
  });

  it('counts from the day a trip was cancelled, and together with the reason for it', async () => {
    await clear();
    const trip = await paidTrip();
    await requestChange(trip.customer, { bookingId: trip.bookingId, kind: 'cancel', departureId: '', startsOn: '', reason: PRIVATE });
    const requestId = await requestOf(trip.bookingId);
    expect(await daysLater(DAYS_KEPT, forgetOldNotes)).toBe(0);
    await answerRequest(await staff(), { requestId, decision: 'approved', answer: 'Get well soon', fee: '' });
    expect(await daysLater(DAYS_KEPT - 1, forgetOldNotes)).toBe(0);
    expect(await daysLater(DAYS_KEPT, forgetOldNotes)).toBe(1);
    const found = await findOwnTrip(trip.customer, trip.bookingId);
    expect(found?.requests).toMatchObject([{ kind: 'cancel', status: 'approved', reason: null, answer: 'Get well soon' }]);
  });

  it('is written down in one place only, because the audit trail and the messages stay', async () => {
    for (const kind of ['move', 'cancel'] as const) {
      const trip = await paidTrip();
      const departureId = kind === 'move' ? await otherDay(trip.departureId) : '';
      await requestChange(trip.customer, { bookingId: trip.bookingId, kind, departureId, startsOn: '', reason: PRIVATE });
      await answerRequest(await staff(), { requestId: await requestOf(trip.bookingId), decision: 'approved', answer: '', fee: '' });
      const places = await rows<{ place: string }>(sql`
        SELECT 'audit' AS place FROM audit_entries e WHERE e::text LIKE ${`%${PRIVATE}%`}
        UNION ALL SELECT 'message' FROM notifications n WHERE n::text LIKE ${`%${PRIVATE}%`}
        UNION ALL SELECT 'booking' FROM bookings b WHERE b::text LIKE ${`%${PRIVATE}%`}
        UNION ALL SELECT 'request' FROM change_requests r WHERE r.booking_id = ${trip.bookingId} AND r::text LIKE ${`%${PRIVATE}%`}`);
      expect(places, kind).toEqual([{ place: 'request' }]);
    }
  });
});
