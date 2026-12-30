import { mkdir, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import { bookingsByIds, bookTrip, cancelBooking, DAYS_KEPT } from '@/modules/bookings';
import { removeForgottenFiles } from '@/modules/files/system';
import { assignOrder } from '@/modules/orders';
import * as travelers from '@/modules/travelers';
import {
  addTraveler, checkDocument, editTraveler, listGroup, listTravelers, mayEnter, openDocument, removeTraveler, sendDocument, travelersOfBookings,
} from '@/modules/travelers';
import { forgetOldDetails } from '@/modules/travelers/system';
import { database } from '@/platform/database';
import { attackActions, fitsName, fitsText } from '../support/attacks';
import { addBooking, addTour, addTrip, addWalkIn, comingDay, manager, pay, PHOTO, shownPrice } from '../support/shop';
import { addPerson, daysLater, failFor, one, outcomeOf, refusalOf, rows, whileChanging, type TestPerson } from '../support/world';

let desk: Promise<TestPerson> | undefined;
const staff = () => (desk ??= addPerson('travel_staff'));
const details = {
  name: 'Lia Santos', birthdate: '1990-04-12', passportNumber: 'p1234567a', passportExpiresOn: comingDay(900), needs: 'No fish', emergencyContact: 'Ana Santos, 0900 555 0190',
};
const noPassport = { ...details, passportNumber: '', passportExpiresOn: '' };

// A trip that this person may enter travelers for. It needs a passport.
async function tripOf(actor: TestPerson): Promise<number> {
  if (actor.role === 'travel_staff') return (await addWalkIn(actor, ['passport', 'visa'])).bookingId;
  const serviceId = await addTrip('any_date', { documents: ['passport', 'visa'] });
  return bookTrip(actor, { serviceId, price: await shownPrice(serviceId), departureId: '', startsOn: comingDay(60), people: '2', note: '' });
}
async function listed(actor: TestPerson, bookingId?: number): Promise<{ bookingId: number; travelerId: number }> {
  const id = bookingId ?? (await tripOf(actor));
  await addTraveler(actor, { ...details, bookingId: id });
  return { bookingId: id, travelerId: Number((await one<{ id: string }>(sql`SELECT max(id) AS id FROM travelers WHERE booking_id = ${id}`)).id) };
}
async function sent(actor: TestPerson): Promise<{ bookingId: number; travelerId: number; documentId: number }> {
  const found = await listed(actor);
  await sendDocument(actor, { travelerId: found.travelerId, kind: 'passport', file: PHOTO });
  return { ...found, documentId: await documentOf(found.travelerId) };
}
const documentOf = async (travelerId: number) => Number((await one<{ id: string }>(sql`SELECT max(id) AS id FROM traveler_documents WHERE traveler_id = ${travelerId}`)).id);
const files = async () => (await readdir(process.env.FILE_FOLDER ?? '')).length;
const both = ['customer', 'travel_staff'] as const;
const accepts = {
  name: fitsName,
  passportNumber: (value: unknown) => value === '999999999',
  needs: fitsText(500),
  emergencyContact: fitsText(150),
};

attackActions(
  'travelers',
  travelers,
  {
    listTravelers: {
      run: (actor, input: { bookingId: unknown }) => listTravelers(actor, input.bookingId),
      who: both,
      good: async (actor) => ({ bookingId: (await listed(actor as TestPerson)).bookingId }),
      changes: [],
    },
    openDocument: {
      run: (actor, input: { documentId: unknown }) => openDocument(actor, input.documentId),
      who: both,
      good: async (actor) => ({ documentId: (await sent(actor as TestPerson)).documentId }),
      changes: ['audit_entries', 'audit_tip'],
      quiet: true,
    },
    listGroup: {
      run: (actor, input: { departureId: unknown }) => listGroup(actor, input.departureId),
      who: ['tour_guide'],
      good: async (actor) => ({ departureId: await addTour({ guide: actor as TestPerson }) }),
      changes: [],
    },
    addTraveler: {
      run: addTraveler,
      who: both,
      good: async (actor) => ({ ...details, bookingId: await tripOf(actor as TestPerson) }),
      changes: ['travelers'],
      optional: ['needs'],
      accepts,
    },
    editTraveler: {
      run: editTraveler,
      who: both,
      good: async (actor) => ({ ...details, name: 'Lea Santos', travelerId: (await listed(actor as TestPerson)).travelerId }),
      changes: ['travelers'],
      optional: ['needs'],
      accepts,
    },
    removeTraveler: {
      run: removeTraveler,
      who: both,
      good: async (actor) => ({ travelerId: (await sent(actor as TestPerson)).travelerId }),
      changes: ['files', 'traveler_documents', 'travelers'],
    },
    sendDocument: {
      run: sendDocument,
      who: both,
      good: async (actor) => ({ travelerId: (await listed(actor as TestPerson)).travelerId, kind: 'passport', file: PHOTO }),
      changes: ['files', 'traveler_documents'],
    },
    checkDocument: {
      run: checkDocument,
      who: ['travel_staff'],
      good: async () => ({ documentId: (await sent(await addPerson('customer'))).documentId, decision: 'rejected', reason: 'Too dark' }),
      changes: ['notifications', 'traveler_documents'],
      accepts: { reason: fitsText(300) },
    },
  },
  ['mayEnter', 'travelersOfBookings'],
);

describe('travelers', () => {
  it('are as many as the booking has people, also when they are sent at once', async () => {
    const customer = await addPerson('customer');
    const bookingId = await tripOf(customer);
    const all = await Promise.allSettled([1, 2, 3, 4].map(() => addTraveler(customer, { ...details, bookingId })));
    expect(all.filter(({ status }) => status === 'fulfilled')).toHaveLength(2);
    expect(await refusalOf(() => addTraveler(customer, { ...details, bookingId }))).toMatch(/listed already/);
  });

  it('give a passport only when the trip needs one', async () => {
    const trip = await addBooking();
    expect(await refusalOf(() => addTraveler(trip.customer, { ...details, bookingId: trip.bookingId }))).toMatch(/does not need a passport/);
    expect(await refusalOf(() => addTraveler(trip.customer, { ...noPassport, passportExpiresOn: comingDay(5), bookingId: trip.bookingId }))).toMatch(/does not need/);
    await addTraveler(trip.customer, { ...noPassport, bookingId: trip.bookingId });
    const customer = await addPerson('customer');
    const bookingId = await tripOf(customer);
    expect(await refusalOf(() => addTraveler(customer, { ...noPassport, bookingId }))).toMatch(/Enter the passport number/);
    expect(await refusalOf(() => addTraveler(customer, { ...details, passportExpiresOn: '', bookingId }))).toMatch(/last day of the passport/);
    for (const wrong of [{ passportExpiresOn: comingDay(-1) }, { birthdate: comingDay(1) }, { birthdate: '1850-01-01' }, { passportNumber: 'AB-123456' }]) {
      await refusalOf(() => addTraveler(customer, { ...details, ...wrong, bookingId }));
    }
  });

  it('belong to the trip of one customer', async () => {
    const { bookingId, travelerId, documentId } = await sent(await addPerson('customer'));
    const stranger = await addPerson('customer');
    for (const work of [
      () => listTravelers(stranger, bookingId),
      () => addTraveler(stranger, { ...details, bookingId }),
      () => editTraveler(stranger, { ...details, travelerId }),
      () => removeTraveler(stranger, { travelerId }),
      () => sendDocument(stranger, { travelerId, kind: 'visa', file: PHOTO }),
      () => openDocument(stranger, documentId),
    ]) {
      const { refusal, changed } = await outcomeOf<unknown>(work);
      expect(refusal).toMatch(/does not exist/);
      expect(changed).toEqual([]);
    }
  });

  it('of a trip that does not exist are refused for staff too', async () => {
    expect(await refusalOf(async () => listTravelers(await staff(), 999_999))).toMatch(/does not exist/);
  });

  it('are entered by staff only for somebody without an account', async () => {
    const { bookingId, travelerId } = await listed(await addPerson('customer'));
    expect(await listTravelers(await staff(), bookingId)).toHaveLength(1);
    for (const work of [
      async () => addTraveler(await staff(), { ...details, bookingId }),
      async () => editTraveler(await staff(), { ...details, travelerId }),
      async () => removeTraveler(await staff(), { travelerId }),
      async () => sendDocument(await staff(), { travelerId, kind: 'passport', file: PHOTO }),
    ]) {
      expect(await refusalOf(work)).toMatch(/has an account/);
    }
  });

  it('are entered by staff while the account of the customer is closed', async () => {
    const customer = await addPerson('customer');
    const { bookingId, travelerId } = await listed(customer);
    const set = (status: string) => rows(sql`UPDATE accounts SET status = ${status} WHERE id = ${customer.accountId}`);
    await set('inactive');
    await addTraveler(await staff(), { ...details, bookingId });
    await editTraveler(await staff(), { ...details, travelerId, name: 'Lia Reyes' });
    await sendDocument(await staff(), { travelerId, kind: 'passport', file: PHOTO });
    await removeTraveler(await staff(), { travelerId });
    expect(await listTravelers(await staff(), bookingId)).toHaveLength(1);
    await set('active');
    expect(await refusalOf(async () => addTraveler(await staff(), { ...details, bookingId }))).toMatch(/has an account/);
    await addTraveler(customer, { ...details, bookingId });
  });

  it('stay as they are when the trip has started or was cancelled', async () => {
    const customer = await addPerson('customer');
    const { bookingId, travelerId } = await listed(customer);
    await daysLater(60, async () => {
      expect(await refusalOf(() => editTraveler(customer, { ...details, name: 'Lea', travelerId }))).toMatch(/already started/);
    });
    await cancelBooking(await staff(), { bookingId, by: 'customer', reason: 'Plans' });
    expect(await refusalOf(() => removeTraveler(customer, { travelerId }))).toMatch(/is cancelled/);
  });

  it('leave no personal detail in the audit trail', async () => {
    const customer = await addPerson('customer');
    const { travelerId } = await listed(customer);
    const { changed } = await outcomeOf(() => editTraveler(customer, { ...details, travelerId }));
    expect(changed).toEqual([]);
    await editTraveler(customer, { ...details, travelerId, passportNumber: 'Z9999999', needs: 'Wheelchair', emergencyContact: 'Rosa' });
    const { text } = await one<{ text: string }>(sql`SELECT string_agg(e::text, ' ') AS text FROM audit_entries e WHERE account_id = ${customer.accountId}`);
    expect(text).toContain('passportNumber, needs, emergencyContact');
    for (const secret of ['Z9999999', 'P1234567A', 'Wheelchair', 'No fish', 'Rosa', 'Ana', '1990-04-12']) expect(text).not.toContain(secret);
  });
});

describe('a document', () => {
  it('is checked by the person who works on the trip, or by anybody while nobody does', async () => {
    const trip = await addBooking({ departureId: await addTour({ serviceId: await addTrip('scheduled', { documents: ['id'] }) }) });
    await addTraveler(trip.customer, { ...noPassport, bookingId: trip.bookingId });
    const [traveler] = await listTravelers(trip.customer, trip.bookingId);
    await sendDocument(trip.customer, { travelerId: traveler?.id, kind: 'id', file: PHOTO });
    const documentId = await documentOf(traveler?.id ?? 0);
    const [worker, other] = [await addPerson('travel_staff'), await staff()];
    await openDocument(other, documentId);
    await pay(trip, '20,000');
    await openDocument(other, documentId);
    const { id: orderId } = await one<{ id: string }>(sql`SELECT id FROM service_orders WHERE booking_id = ${trip.bookingId}`);
    await assignOrder(await manager(), { orderId, accountId: worker.accountId });
    for (const work of [
      () => openDocument(other, documentId),
      () => listTravelers(other, trip.bookingId),
      () => checkDocument(other, { documentId, decision: 'verified', reason: '' }),
    ]) {
      const { refusal, changed } = await outcomeOf<unknown>(work);
      expect(refusal).toMatch(/works on this trip/);
      expect(changed).toEqual([]);
    }
    await checkDocument(worker, { documentId, decision: 'verified', reason: 'ignored' });
    expect((await listTravelers(trip.customer, trip.bookingId))[0]?.documents[0]).toMatchObject({ status: 'verified', reason: null });
  });

  it('is checked once, and a rejection needs a reason', async () => {
    const { documentId } = await sent(await addPerson('customer'));
    const person = await staff();
    expect(await refusalOf(() => checkDocument(person, { documentId, decision: 'rejected', reason: '' }))).toMatch(/what is wrong/);
    const answers = (['verified', 'rejected'] as const).map((decision) => checkDocument(person, { documentId, decision, reason: 'Dark' }));
    expect((await Promise.allSettled(answers)).filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
    expect(await refusalOf(() => checkDocument(person, { documentId, decision: 'verified', reason: '' }))).toMatch(/already checked/);
  });

  it('is not checked any more when the trip is cancelled or completed', async () => {
    for (const status of ['cancelled', 'completed']) {
      const { bookingId, documentId } = await sent(await addPerson('customer'));
      const end = (to: string) =>
        rows(sql`UPDATE bookings SET status = ${to}, cancel_reason = ${to === 'cancelled' ? 'x' : null}, cancelled_at = ${to === 'cancelled' ? new Date() : null} WHERE id = ${bookingId}`);
      await end(status);
      for (const decision of ['rejected', 'verified']) {
        const { refusal, changed } = await outcomeOf(async () => checkDocument(await staff(), { documentId, decision, reason: 'Dark' }));
        expect(refusal, decision).toMatch(new RegExp(`is ${status}`));
        expect(changed).toEqual([]);
      }
      await end('confirmed');
      await checkDocument(await staff(), { documentId, decision: 'verified', reason: '' });
    }
  });

  it('is never checked by the customer who sent it', async () => {
    const customer = await addPerson('customer');
    const { documentId } = await sent(customer);
    const { refusal, changed } = await outcomeOf(() => checkDocument(customer, { documentId, decision: 'verified', reason: '' }));
    expect(refusal).toMatch(/does not include/);
    expect(changed).toEqual([]);
  });

  it('is replaced until it is verified, and the old file is gone', async () => {
    const customer = await addPerson('customer');
    const { travelerId, documentId } = await sent(customer);
    const before = await files();
    await sendDocument(customer, { travelerId, kind: 'passport', file: PHOTO });
    expect(await files()).toBe(before);
    expect(await refusalOf(async () => checkDocument(await staff(), { documentId, decision: 'verified', reason: '' }))).toMatch(/replaced/);
    await checkDocument(await staff(), { documentId: await documentOf(travelerId), decision: 'rejected', reason: 'Dark' });
    await sendDocument(customer, { travelerId, kind: 'passport', file: PHOTO });
    await checkDocument(await staff(), { documentId: await documentOf(travelerId), decision: 'verified', reason: '' });
    expect(await refusalOf(() => sendDocument(customer, { travelerId, kind: 'passport', file: PHOTO }))).toMatch(/already verified/);
    expect(await files()).toBe(before);
    await removeTraveler(customer, { travelerId });
    expect(await files()).toBe(before - 1);
  });

  it('is one that the trip needs', async () => {
    const customer = await addPerson('customer');
    const { travelerId } = await listed(customer);
    expect(await refusalOf(() => sendDocument(customer, { travelerId, kind: 'id', file: PHOTO }))).toMatch(/does not need this document/);
  });

  it('is checked again when the person changes, but not for a new contact', async () => {
    const customer = await addPerson('customer');
    const { bookingId, travelerId, documentId } = await sent(customer);
    const status = async () => (await listTravelers(customer, bookingId))[0]?.documents[0]?.status;
    // Somebody looks at the old name while the customer corrects it.
    await editTraveler(customer, { ...details, travelerId, name: 'Lia Marie Santos' });
    expect(await refusalOf(async () => checkDocument(await staff(), { documentId, decision: 'verified', reason: '' }))).toMatch(/replaced/);
    await checkDocument(await staff(), { documentId: await documentOf(travelerId), decision: 'verified', reason: '' });
    await editTraveler(customer, { ...details, travelerId, name: 'Lia Marie Santos', emergencyContact: 'Rosa', needs: '' });
    expect(await status()).toBe('verified');
    for (const change of [{ name: 'Lea Santos' }, { birthdate: '1991-04-12' }, { passportNumber: 'Z9999999' }, { passportExpiresOn: comingDay(800) }]) {
      await editTraveler(customer, { ...details, travelerId, ...change });
      expect(await status(), Object.keys(change)[0]).toBe('pending');
      await checkDocument(await staff(), { documentId: await documentOf(travelerId), decision: 'verified', reason: '' });
    }
  });

  it('is decided with what is true after a change that is going on', async () => {
    const customer = await addPerson('customer');
    const { bookingId, travelerId, documentId } = await sent(customer);
    const refusal = await whileChanging(sql`UPDATE traveler_documents SET status = 'verified' WHERE id = ${documentId}`, () =>
      sendDocument(customer, { travelerId, kind: 'passport', file: PHOTO }),
    );
    expect(refusal).toMatch(/already verified/);
    const cancelled = await whileChanging(sql`UPDATE bookings SET status = 'cancelled', cancel_reason = 'x', cancelled_at = now() WHERE id = ${bookingId}`, () =>
      addTraveler(customer, { ...details, bookingId }),
    );
    expect(cancelled).toMatch(/is cancelled/);

    const other = await listed(customer);
    const removing = sql`WITH held AS (UPDATE bookings SET note = note WHERE id = ${other.bookingId}) DELETE FROM travelers WHERE id = ${other.travelerId}`;
    expect(await whileChanging(removing, () => editTraveler(customer, { ...details, travelerId: other.travelerId, name: 'Lea' }))).toMatch(/does not exist/);
  });

  it('never tells where the file is', async () => {
    const customer = await addPerson('customer');
    const { bookingId } = await sent(customer);
    expect(JSON.stringify(await listTravelers(customer, bookingId))).not.toMatch(/fileKey|\.png/);
  });
});

it('a page offers to enter details exactly when it works', async () => {
  const customer = await addPerson('customer');
  const member = await staff();
  const [online, walkIn] = [await tripOf(customer), await tripOf(member)];
  const cancelled = await tripOf(customer);
  await cancelBooking(member, { bookingId: cancelled, by: 'customer', reason: 'Plans' });
  const answers = async (actor: TestPerson, bookingId: number) => {
    const trip = (await bookingsByIds(database(), [bookingId])).get(bookingId);
    if (!trip) throw new Error('The trip is missing.');
    const { refusal } = await outcomeOf(() => addTraveler(actor, { ...details, bookingId }));
    return [mayEnter(actor, trip), refusal === null];
  };
  expect(await answers(customer, online)).toEqual([true, true]);
  expect(await answers(member, walkIn)).toEqual([true, true]);
  expect(await answers(member, online)).toEqual([false, false]);
  expect(await answers(customer, cancelled)).toEqual([false, false]);
  expect(await daysLater(60, () => answers(customer, online))).toEqual([false, false]);
});

describe('the details of a trip that is over', () => {
  // The number of days from today to the last day of the trip.
  const lastDayOf = async (bookingId: number) => (await one<{ days: number }>(sql`SELECT ends_on - ${comingDay(0)}::date AS days FROM bookings WHERE id = ${bookingId}`)).days;
  const documentsOf = async (bookingId: number) => (await travelersOfBookings(database(), [bookingId])).get(bookingId)?.[0]?.documents.length;
  // Trips of the other tests would be counted too.
  const clear = () => daysLater(5000, forgetOldDetails);

  it('are deleted after thirty days, and only the name stays', async () => {
    await clear();
    const customer = await addPerson('customer');
    const { bookingId, documentId } = await sent(customer);
    const last = await lastDayOf(bookingId);
    const before = await files();
    const early = await daysLater(last + DAYS_KEPT - 1, () => outcomeOf(forgetOldDetails));
    expect([early.result, early.changed]).toEqual([0, []]);
    const { result, changed } = await daysLater(last + DAYS_KEPT, () => outcomeOf(forgetOldDetails));
    expect([result, changed]).toEqual([1, ['audit_entries', 'audit_tip', 'files', 'traveler_documents', 'travelers']]);
    expect(await files()).toBe(before - 1);
    expect(await refusalOf(() => openDocument(customer, documentId))).toMatch(/does not exist/);
    expect((await listTravelers(customer, bookingId))[0]).toMatchObject({
      name: 'Lia Santos', birthdate: null, needs: null, emergencyContact: null, passportNumber: null, passportExpiresOn: null, documents: [],
    });
    expect(await one(sql`SELECT person, summary FROM audit_entries ORDER BY id DESC LIMIT 1`)).toEqual({
      person: 'System', summary: `Booking ${bookingId}: the details of 1 traveler and 1 document, because the trip was over for 30 days`,
    });
    const again = await daysLater(last + DAYS_KEPT, () => outcomeOf(forgetOldDetails));
    expect([again.result, again.changed]).toEqual([0, []]);
  });

  it('are deleted thirty days after a cancellation, also when the trip is still to come', async () => {
    await clear();
    const { bookingId } = await sent(await addPerson('customer'));
    const other = await sent(await addPerson('customer'));
    expect(await lastDayOf(bookingId)).toBeGreaterThan(DAYS_KEPT + 5);
    await daysLater(5, async () => cancelBooking(await staff(), { bookingId, by: 'customer', reason: 'Plans' }));
    expect(await daysLater(DAYS_KEPT + 4, forgetOldDetails)).toBe(0);
    expect(await daysLater(DAYS_KEPT + 5, forgetOldDetails)).toBe(1);
    expect(await documentsOf(bookingId)).toBe(0);
    expect(await documentsOf(other.bookingId)).toBe(1);
  });

  it('are not kept longer by a cancellation after the trip', async () => {
    await clear();
    const { bookingId } = await sent(await addPerson('customer'));
    const last = await lastDayOf(bookingId);
    await database().execute(sql`UPDATE bookings SET status = 'cancelled', cancel_reason = 'x', cancelled_at = now() + make_interval(days => ${last + 20}) WHERE id = ${bookingId}`);
    expect(await daysLater(last + DAYS_KEPT, forgetOldDetails)).toBe(1);
  });

  it('stay when the trip is moved at the same moment', async () => {
    await clear();
    const { bookingId } = await sent(await addPerson('customer'));
    const last = await lastDayOf(bookingId);
    await daysLater(last + DAYS_KEPT, () =>
      whileChanging(sql`UPDATE bookings SET ends_on = ends_on + 1 WHERE id = ${bookingId}`, forgetOldDetails),
    );
    expect(await documentsOf(bookingId)).toBe(1);
  });

  it('are deleted once by two runs at the same moment', async () => {
    await clear();
    await sent(await addPerson('customer'));
    const runs = await daysLater(500, () => Promise.all([forgetOldDetails(), forgetOldDetails()]));
    expect(runs.sort()).toEqual([0, 1]);
  });

  it('are forgotten without a file too, and never those of other trips', async () => {
    await clear();
    const old = await listed(await addPerson('customer'));
    const other = await sent(await addPerson('customer'));
    await database().execute(sql`UPDATE bookings SET ends_on = ends_on + 200 WHERE id = ${other.bookingId}`);
    expect(await daysLater((await lastDayOf(old.bookingId)) + DAYS_KEPT, forgetOldDetails)).toBe(1);
    const numberOf = async (bookingId: number) => (await travelersOfBookings(database(), [bookingId])).get(bookingId)?.[0]?.passportNumber;
    expect([await numberOf(old.bookingId), await numberOf(other.bookingId)]).toEqual([null, 'P1234567A']);
    expect(await documentsOf(other.bookingId)).toBe(1);
  });

  it('are gone for the guide too, also when the trip needed no documents', async () => {
    await clear();
    const guide = await addPerson('tour_guide');
    const departureId = await addTour({ guide });
    const trip = await addBooking({ departureId });
    await addTraveler(trip.customer, { ...noPassport, bookingId: trip.bookingId });
    await pay(trip, '20,000');
    const last = await lastDayOf(trip.bookingId);
    const seen = async () => (await listGroup(guide, departureId)).map(({ name, needs, emergencyContact }) => [name, needs, emergencyContact]);
    expect(await daysLater(last + DAYS_KEPT - 1, forgetOldDetails)).toBe(0);
    expect(await seen()).toEqual([['Lia Santos', 'No fish', details.emergencyContact]]);
    expect(await daysLater(last + DAYS_KEPT, forgetOldDetails)).toBe(1);
    expect(await seen()).toEqual([['Lia Santos', null, null]]);
  });

  it('are not reported again when another run was faster', async () => {
    await clear();
    const { bookingId, travelerId } = await sent(await addPerson('customer'));
    const faster = sql`WITH held AS (UPDATE bookings SET note = note WHERE id = ${bookingId}), gone AS (DELETE FROM traveler_documents WHERE traveler_id = ${travelerId})
      UPDATE travelers SET birthdate = NULL, needs = NULL, emergency_contact = NULL, passport_number = NULL, passport_expires_on = NULL WHERE id = ${travelerId}`;
    const entries = async () => (await one<{ total: number }>(sql`SELECT count(*)::int AS total FROM audit_entries WHERE action = 'Delete traveler details'`)).total;
    const before = await entries();
    await daysLater(500, () => whileChanging(faster, forgetOldDetails));
    expect(await entries()).toBe(before);
  });

  it('are tried again when one trip fails, and do not hold up the others', async () => {
    await clear();
    const [stuck, other] = [await sent(await addPerson('customer')), await sent(await addPerson('customer'))];
    const before = await files();
    await daysLater(500, async () => {
      await failFor('travelers', 'UPDATE', sql`OLD.booking_id = ${sql.raw(String(stuck.bookingId))}`, async () => {
        await expect(forgetOldDetails()).rejects.toThrow('The details of 1 trip could not be deleted.');
      });
      // Nothing of the failed trip is gone, also not its file.
      expect([await documentsOf(stuck.bookingId), await documentsOf(other.bookingId), await files()]).toEqual([1, 0, before - 1]);
      expect((await openDocument(await staff(), stuck.documentId)).bytes).toEqual(PHOTO);
      expect(await forgetOldDetails()).toBe(1);
      expect([await documentsOf(stuck.bookingId), await files()]).toEqual([0, before - 2]);
    });
  });

  it('are deleted also while the storage is down, and the file follows', async () => {
    await clear();
    const { bookingId, documentId } = await sent(await addPerson('customer'));
    const { file_key: key } = await one<{ file_key: string }>(sql`SELECT file_key FROM traveler_documents WHERE id = ${documentId}`);
    // A folder in the place of the file cannot be deleted like a file.
    const place = join(process.env.FILE_FOLDER ?? '', key);
    await rm(place);
    await mkdir(place);
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await daysLater(500, forgetOldDetails)).toBe(1);
    expect(logged).toHaveBeenCalledTimes(1);
    logged.mockRestore();
    expect(await documentsOf(bookingId)).toBe(0);
    await expect(daysLater(501, removeForgottenFiles)).rejects.toThrow('1 forgotten file could not be deleted.');
    await rm(place, { recursive: true });
    expect(await daysLater(501, removeForgottenFiles)).toBe(1);
  });
});

describe('a group', () => {
  it('shows a guide the own people, with needs and contacts and nothing more', async () => {
    const guide = await addPerson('tour_guide');
    const departureId = await addTour({ guide });
    const [paid, unpaid] = [await addBooking({ departureId }), await addBooking({ departureId })];
    for (const trip of [paid, unpaid]) await addTraveler(trip.customer, { ...noPassport, bookingId: trip.bookingId });
    await pay(paid, '20,000');
    const group = await listGroup(guide, departureId);
    expect(group).toEqual([{ id: group[0]?.id, name: 'Lia Santos', needs: 'No fish', emergencyContact: details.emergencyContact, customer: 'Casey customer' }]);
    const other = await addPerson('tour_guide');
    expect(await refusalOf(() => listGroup(other, departureId))).toMatch(/not one of your departures/);
  });

  it('can be asked for many trips, or none', async () => {
    const { bookingId } = await listed(await addPerson('customer'));
    expect((await travelersOfBookings(database(), [bookingId])).get(bookingId)).toHaveLength(1);
    expect((await travelersOfBookings(database(), [])).size).toBe(0);
  });
});
