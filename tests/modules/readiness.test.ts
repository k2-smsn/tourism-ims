import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { cancelBooking } from '@/modules/bookings';
import { editService } from '@/modules/catalog';
import { assignGuide } from '@/modules/departures';
import { assignOrder, finishTask, skipTask } from '@/modules/orders';
import * as readiness from '@/modules/readiness';
import { listComingTrips, readinessOf, type CheckName } from '@/modules/readiness';
import { monthsAfter } from '@/modules/readiness/judge';
import { addTraveler, checkDocument, editTraveler, listTravelers, sendDocument } from '@/modules/travelers';
import { attackActions } from '../support/attacks';
import { addBooking, addOrder, addSupplierFor, addTour, addTrip, comingDay, manager, pay, PHOTO, sendPayment, serviceDetails, type TestTrip } from '../support/shop';
import { addPerson, daysLater, one, type TestPerson } from '../support/world';

let desk: Promise<TestPerson> | undefined;
const staff = () => (desk ??= addPerson('travel_staff'));
const checkOf = async (trip: Pick<TestTrip, 'bookingId'>, name: CheckName) =>
  (await readinessOf(await staff(), trip.bookingId))?.checks.find((check) => check.name === name);
const traveler = { name: 'Lia Santos', birthdate: '1990-04-12', passportNumber: '', passportExpiresOn: '', needs: '', emergencyContact: 'Ana Santos' };

attackActions(
  'readiness',
  readiness,
  {
    listComingTrips: { run: listComingTrips, who: ['manager', 'travel_staff'], good: () => ({}), changes: [] },
    readinessOf: {
      run: (actor, input: { bookingId: number }) => readinessOf(actor, input.bookingId),
      who: ['manager', 'travel_staff', 'customer'],
      good: async () => ({ bookingId: (await addBooking()).bookingId }),
      changes: [],
      // The number comes from the system and never from a form, so an odd one only finds nothing.
      accepts: { bookingId: () => true },
    },
  },
  ['comingReadiness'],
);

describe('each check', () => {
  it('starts with who has to act and until when', async () => {
    const trip = await addBooking();
    const found = await readinessOf(trip.customer, trip.bookingId);
    expect(found?.state).toBe('needs_work');
    expect(found?.checks.map(({ name, done, acts, dueOn }) => [name, done, acts, dueOn])).toEqual([
      ['payment', false, 'customer', comingDay(2)],
      ['travelers', false, 'customer', comingDay(46)],
      ['documents', true, null, null],
      ['reservations', false, 'staff', null],
      ['preparation', false, 'staff', null],
      ['people', false, 'staff', null],
    ]);
  });

  it('follows the money', async () => {
    const trip = await addBooking();
    await sendPayment(trip, '6,000');
    expect(await checkOf(trip, 'payment')).toMatchObject({ acts: 'customer', text: 'PHP 14,000.00 is left to pay' });
    await sendPayment(trip, '14,000');
    expect(await checkOf(trip, 'payment')).toMatchObject({ done: false, acts: 'staff' });
    const paid = await addBooking();
    await pay(paid, '20,000');
    expect(await checkOf(paid, 'payment')).toMatchObject({ done: true, acts: null });
  });

  it('follows the travelers and their documents', async () => {
    const serviceId = await addTrip('scheduled', { documents: ['passport', 'visa'] });
    const trip = await addBooking({ departureId: await addTour({ serviceId }), people: 1 });
    const { customer, bookingId } = trip;
    expect(await checkOf(trip, 'documents')).toMatchObject({ acts: 'customer', text: 'Documents of everybody are needed' });
    // The trip ends in 63 days.
    const lasting = monthsAfter(comingDay(63), 6);
    const details = { ...traveler, passportNumber: 'P1234567', passportExpiresOn: comingDay(200) };
    await addTraveler(customer, { ...details, bookingId });
    expect(await checkOf(trip, 'travelers')).toMatchObject({ done: true });
    expect(await checkOf(trip, 'documents')).toMatchObject({ acts: 'customer', text: 'The passport of Lia Santos has to last six months after the trip' });
    const travelerId = (await listTravelers(customer, bookingId))[0]?.id;
    await editTraveler(customer, { ...details, travelerId, passportExpiresOn: lasting });
    expect(await checkOf(trip, 'documents')).toMatchObject({ text: 'The passport of Lia Santos is missing' });

    for (const kind of ['passport', 'visa']) await sendDocument(customer, { travelerId, kind, file: PHOTO });
    expect(await checkOf(trip, 'documents')).toMatchObject({ acts: 'staff', text: '2 documents to check' });
    const [passport, visa] = (await listTravelers(customer, bookingId))[0]?.documents ?? [];
    await checkDocument(await staff(), { documentId: passport?.id, decision: 'verified', reason: '' });
    await checkDocument(await staff(), { documentId: visa?.id, decision: 'rejected', reason: 'Dark' });
    expect(await checkOf(trip, 'documents')).toMatchObject({ acts: 'customer', text: 'The visa of Lia Santos has to be sent again' });
    await sendDocument(customer, { travelerId, kind: 'visa', file: PHOTO });
    const again = (await listTravelers(customer, bookingId))[0]?.documents.find(({ kind }) => kind === 'visa');
    await checkDocument(await staff(), { documentId: again?.id, decision: 'verified', reason: '' });
    expect(await checkOf(trip, 'documents')).toMatchObject({ done: true });
  });

  it('asks for the passport of somebody who was listed before the trip needed one', async () => {
    const details = serviceDetails();
    const serviceId = await addTrip('scheduled', details);
    const trip = await addBooking({ departureId: await addTour({ serviceId }), people: 1 });
    await addTraveler(trip.customer, { ...traveler, bookingId: trip.bookingId });
    await editService(await manager(), { ...details, serviceId, documents: ['passport'] });
    const travelerId = (await listTravelers(trip.customer, trip.bookingId))[0]?.id;
    const verify = async () => {
      await sendDocument(trip.customer, { travelerId, kind: 'passport', file: PHOTO });
      await checkDocument(await staff(), { documentId: (await listTravelers(trip.customer, trip.bookingId))[0]?.documents[0]?.id, decision: 'verified', reason: '' });
    };
    await verify();
    // Nobody could compare the file with a number or a last day.
    expect(await checkOf(trip, 'documents')).toMatchObject({ done: false, acts: 'customer', text: 'The passport number of Lia Santos is missing' });
    await editTraveler(trip.customer, { ...traveler, travelerId, passportNumber: 'P1234567', passportExpiresOn: comingDay(900) });
    expect(await checkOf(trip, 'documents')).toMatchObject({ done: false, acts: 'staff', text: '1 document to check' });
    await verify();
    expect(await checkOf(trip, 'documents')).toMatchObject({ done: true });
  });

  it('counts six months as people do', () => {
    expect(monthsAfter('2027-01-15', 6)).toBe('2027-07-15');
    expect(monthsAfter('2027-08-31', 6)).toBe('2028-02-29');
    expect(monthsAfter('2026-08-31', 6)).toBe('2027-02-28');
    expect(monthsAfter('2027-12-31', 6)).toBe('2028-06-30');
  });
});

describe('a trip', () => {
  it('becomes ready when all six are done', async () => {
    const person = await staff();
    const trip = await addOrder();
    expect(await checkOf(trip, 'people')).toMatchObject({ text: 'Nobody is assigned yet', dueOn: comingDay(50) });
    await assignOrder(await manager(), { orderId: trip.orderId, accountId: person.accountId });
    expect(await checkOf(trip, 'people')).toMatchObject({ text: 'The tour has no guide yet' });
    await assignGuide(await manager(), { departureId: trip.departureId, guideId: (await addPerson('tour_guide')).accountId });
    expect(await checkOf(trip, 'reservations')).toMatchObject({ text: 'Book the boat', dueOn: comingDay(40), acts: 'staff' });
    await finishTask(person, { taskId: trip.taskIds[0], supplierId: await addSupplierFor(person), reference: 'BOAT 7' });
    expect(await checkOf(trip, 'reservations')).toMatchObject({ done: true });
    await skipTask(person, { taskId: trip.taskIds[1], reason: 'Not needed' });
    expect((await readinessOf(person, trip.bookingId))?.state).toBe('needs_work');
    for (const name of ['Lia Santos', 'Marco Reyes']) await addTraveler(trip.customer, { ...traveler, name, bookingId: trip.bookingId });
    const found = await readinessOf(trip.customer, trip.bookingId);
    expect(found?.state).toBe('ready');
    await daysLater(59, async () => expect((await readinessOf(person, trip.bookingId))?.state).toBe('ready'));
  });

  it('is asked until the last day of the trip, and not after it', async () => {
    const person = await staff();
    const trip = await addBooking();
    const { days } = await one<{ days: number }>(sql`SELECT ends_on - ${comingDay(0)}::date AS days FROM bookings WHERE id = ${trip.bookingId}`);
    await daysLater(days, async () => expect(await readinessOf(person, trip.bookingId)).not.toBeNull());
    await daysLater(days + 1, async () => expect(await readinessOf(person, trip.bookingId)).toBeNull());
  });

  it('is at risk with one late check, or with an open one a week before', async () => {
    const person = await staff();
    const trip = await addOrder(person);
    const stateIn = (days: number) => daysLater(days, async () => (await readinessOf(person, trip.bookingId))?.state);
    // The reservation is due 40 days from now, and the trip leaves in 60.
    expect([await stateIn(0), await stateIn(40), await stateIn(41)]).toEqual(['needs_work', 'needs_work', 'at_risk']);
    // Without a date only the last week counts.
    const unpaid = await addBooking({ inDays: 8 });
    await pay(unpaid, '20,000');
    expect((await readinessOf(person, unpaid.bookingId))?.state).toBe('at_risk');
    const early = await addBooking({ inDays: 30 });
    await pay(early, '20,000');
    expect((await readinessOf(person, early.bookingId))?.state).toBe('needs_work');
    await daysLater(23, async () => expect((await readinessOf(person, early.bookingId))?.state).toBe('at_risk'));
  });

  it('that is cancelled or somebody else’s has no answer', async () => {
    const trip = await addBooking();
    expect(await readinessOf(await addPerson('customer'), trip.bookingId)).toBeNull();
    expect(await readinessOf(await staff(), 999_999)).toBeNull();
    await cancelBooking(await staff(), { bookingId: trip.bookingId, by: 'agency', reason: 'Storm' });
    expect(await readinessOf(trip.customer, trip.bookingId)).toBeNull();
  });
});

describe('the coming trips', () => {
  it('are listed with the next one first, and counted by state', async () => {
    const person = await staff();
    const next = await addBooking({ inDays: 1 });
    const { trips, counts, total } = await listComingTrips(person, {});
    expect(trips.map(({ startsOn }) => startsOn)).toEqual(trips.map(({ startsOn }) => startsOn).sort());
    expect(counts.ready + counts.needs_work + counts.at_risk).toBe(total);
    const risky = await listComingTrips(person, { state: 'at_risk' });
    expect(risky.total).toBe(counts.at_risk);
    expect(risky.trips.some(({ id }) => id === next.bookingId)).toBe(true);
    expect((await listComingTrips(person, { state: 'king' })).total).toBe(0);
    await daysLater(4, async () => expect((await listComingTrips(person, {})).trips.some(({ id }) => id === next.bookingId)).toBe(true));
    await daysLater(5, async () => expect((await listComingTrips(person, {})).trips.some(({ id }) => id === next.bookingId)).toBe(false));
  });
});
