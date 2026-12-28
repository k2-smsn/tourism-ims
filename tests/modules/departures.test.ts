import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { editService } from '@/modules/catalog';
import * as departures from '@/modules/departures';
import {
  addDeparture, assignGuide, bookableDepartures, cancelDeparture, changeSeats, completeDeparture, departureIdsOfGuide, departuresByIds,
  findDeparture, informGroup, listDepartures, listGuides, listOwnDepartures, lockDeparture, openDeparture, releaseSeats, takeSeats,
} from '@/modules/departures';
import { answerLeave, requestLeave } from '@/modules/employees';
import { changeRole, closeAccount } from '@/modules/identity';
import { change, database } from '@/platform/database';
import { attackActions, fitsText, madeUpId } from '../support/attacks';
import { addTour, addTrip, comingDay, manager, serviceDetails } from '../support/shop';
import { addPerson, daysLater, one, outcomeOf, refusalOf, whileChanging, type TestPerson } from '../support/world';

const tour = async () => ({ departureId: await addTour() });
const take = (departureId: number, people: number) => change((tx) => takeSeats(tx, departureId, people));
const led = async (actor: TestPerson, inDays?: number) => addTour({ inDays, days: '1', guide: actor.role === 'tour_guide' ? actor : undefined });

attackActions(
  'departures',
  departures,
  {
    listDepartures: { run: listDepartures, who: ['manager', 'travel_staff'], good: () => ({}), changes: [] },
    findDeparture: {
      run: (actor, input: { departureId: unknown }) => findDeparture(actor, input.departureId),
      who: ['manager', 'travel_staff'],
      good: tour,
      changes: [],
      accepts: { departureId: madeUpId },
    },
    listGuides: { run: listGuides, who: ['manager'], good: () => ({}), changes: [] },
    listOwnDepartures: { run: listOwnDepartures, who: ['tour_guide'], good: () => ({}), changes: [] },
    addDeparture: {
      run: addDeparture,
      who: ['manager'],
      good: async () => ({ serviceId: await addTrip(), startsOn: comingDay(30), seats: '12' }),
      changes: ['departures'],
    },
    changeSeats: { run: changeSeats, who: ['manager'], good: async () => ({ ...(await tour()), seats: '14' }), changes: ['departures'] },
    openDeparture: { run: openDeparture, who: ['manager'], good: async () => ({ ...(await tour()), open: 'no' }), changes: ['departures'] },
    assignGuide: {
      run: assignGuide,
      who: ['manager'],
      good: async () => ({ ...(await tour()), guideId: (await addPerson('tour_guide')).accountId }),
      changes: ['departures', 'notifications'],
      optional: ['guideId'],
    },
    cancelDeparture: {
      run: cancelDeparture,
      who: ['manager'],
      good: async () => ({ ...(await tour()), reason: 'Storm warning' }),
      changes: ['departures'],
      accepts: { reason: fitsText(300) },
    },
    informGroup: {
      run: informGroup,
      who: ['tour_guide', 'manager'],
      good: async (actor) => ({ departureId: await led(actor as TestPerson), text: 'Meet at the pier.\nBring water.' }),
      changes: ['departure_messages'],
      accepts: { text: fitsText(1000) },
    },
    completeDeparture: {
      run: (actor, input: { departureId: unknown }) => daysLater(60, () => completeDeparture(actor, input)),
      who: ['tour_guide', 'manager'],
      good: async (actor) => ({ departureId: await led(actor as TestPerson) }),
      changes: ['departures'],
    },
  },
  [
    'bookableDepartures', 'departureIdsOfGuide', 'departuresBetween', 'departuresByIds', 'departuresOnOffer', 'lockDeparture', 'messagesOf', 'onLeaveApproved', 'onStaffLeavesRole',
    'releaseSeats', 'takeSeats',
  ],
);

describe('planning departures', () => {
  it('is only for scheduled tours, once a day', async () => {
    const planner = await manager();
    const serviceId = await addTrip('any_date');
    expect(await refusalOf(() => addDeparture(planner, { serviceId, startsOn: comingDay(9), seats: 5 }))).toMatch(/scheduled/);
    const input = { serviceId: await addTrip(), startsOn: comingDay(9), seats: 5 };
    const departureId = await addDeparture(planner, input);
    expect(await refusalOf(() => addDeparture(planner, input))).toMatch(/already leaves/);
    await cancelDeparture(planner, { departureId, reason: 'Storm' });
    await addDeparture(planner, input);
    for (const days of [0, -1, 731]) await refusalOf(() => addDeparture(planner, { ...input, startsOn: comingDay(days) }));
  });

  it('keeps the days it was made with', async () => {
    const planner = await manager();
    const serviceId = await addTrip();
    const departureId = await addTour({ serviceId, inDays: 20 });
    await editService(planner, { ...serviceDetails(), serviceId, days: '9' });
    expect((await findDeparture(planner, departureId))?.departure.endsOn).toBe(comingDay(23));
  });

  it('never goes below the seats that are taken', async () => {
    const planner = await manager();
    const { departureId } = await tour();
    await take(departureId, 6);
    expect(await refusalOf(() => changeSeats(planner, { departureId, seats: 5 }))).toMatch(/6 seats/);
    await changeSeats(planner, { departureId, seats: 6 });
  });

  it('ends when the departure is cancelled or completed', async () => {
    const planner = await manager();
    const cancelled = await addTour();
    await cancelDeparture(planner, { departureId: cancelled, reason: 'Storm' });
    const completed = await addTour({ inDays: 1, days: '1' });
    await daysLater(1, () => completeDeparture(planner, { departureId: completed }));
    for (const departureId of [cancelled, completed]) {
      for (const work of [
        () => changeSeats(planner, { departureId, seats: 9 }),
        () => openDeparture(planner, { departureId, open: 'yes' }),
        () => assignGuide(planner, { departureId, guideId: '' }),
        () => cancelDeparture(planner, { departureId, reason: 'Again' }),
        () => informGroup(planner, { departureId, text: 'Hello' }),
        () => completeDeparture(planner, { departureId }),
      ]) {
        const { refusal, changed } = await outcomeOf(work);
        expect(refusal).toMatch(/This departure is (cancelled|completed)/);
        expect(changed).toEqual([]);
      }
    }
  });

  it('cannot cancel a tour that is over', async () => {
    const planner = await manager();
    const departureId = await addTour({ inDays: 1, days: '1' });
    await daysLater(2, async () => expect(await refusalOf(() => cancelDeparture(planner, { departureId, reason: 'Late' }))).toMatch(/is over/));
  });

  it('shows coming and past departures', async () => {
    const planner = await manager();
    const departureId = await addTour({ inDays: 1, days: '1' });
    const has = async (when: string) => (await listDepartures(planner, { when })).some(({ id }) => id === departureId);
    expect([await has('coming'), await has('past')]).toEqual([true, false]);
    await daysLater(2, async () => expect([await has('coming'), await has('past')]).toEqual([false, true]));
  });
});

describe('guides', () => {
  it('never have two tours or leave on the same days', async () => {
    const planner = await manager();
    const guide = await addPerson('tour_guide');
    await addTour({ inDays: 60, guide });
    const touching = await addTour({ inDays: 63 });
    expect(await refusalOf(() => assignGuide(planner, { departureId: touching, guideId: guide.accountId }))).toMatch(/another tour/);
    const free = await addTour({ inDays: 64 });
    await assignGuide(planner, { departureId: free, guideId: guide.accountId });
    await assignGuide(planner, { departureId: free, guideId: guide.accountId });

    await requestLeave(guide, { from: comingDay(100), to: comingDay(101), reason: 'Rest' });
    const { id } = await one<{ id: string }>(sql`SELECT max(id) AS id FROM leaves`);
    await answerLeave(planner, { leaveId: id, decision: 'approved', answer: '' });
    const during = await addTour({ inDays: 98 });
    expect(await refusalOf(() => assignGuide(planner, { departureId: during, guideId: guide.accountId }))).toMatch(/on leave/);
  });

  it('get only one of two tours given at the same moment', async () => {
    const planner = await manager();
    const guide = await addPerson('tour_guide');
    const tours = [await addTour(), await addTour()];
    const both = await Promise.allSettled(tours.map((departureId) => assignGuide(planner, { departureId, guideId: guide.accountId })));
    expect(both.filter((one) => one.status === 'fulfilled')).toHaveLength(1);
  });

  it('keep their account, role and work days while they have a tour', async () => {
    const [planner, administrator, guide] = [await manager(), await addPerson('administrator'), await addPerson('tour_guide')];
    const departureId = await addTour({ guide });
    expect(await refusalOf(() => closeAccount(administrator, { accountId: guide.accountId }))).toMatch(/still guides/);
    expect(await refusalOf(() => changeRole(administrator, { accountId: guide.accountId, role: 'manager' }))).toMatch(/still guides/);
    await requestLeave(guide, { from: comingDay(61), to: comingDay(61), reason: 'Rest' });
    const { id } = await one<{ id: string }>(sql`SELECT max(id) AS id FROM leaves`);
    expect(await refusalOf(() => answerLeave(planner, { leaveId: id, decision: 'approved', answer: '' }))).toMatch(/has a departure/);
    await assignGuide(planner, { departureId, guideId: '' });
    await closeAccount(administrator, { accountId: guide.accountId });
  });

  it('are people who work here as a guide', async () => {
    const planner = await manager();
    const { departureId } = await tour();
    for (const person of [await addPerson('travel_staff'), await addPerson('customer'), await addPerson('tour_guide', 'inactive'), await addPerson('tour_guide', 'invited')]) {
      expect(await refusalOf(() => assignGuide(planner, { departureId, guideId: person.accountId }))).toMatch(/somebody who works here/);
      expect((await listGuides(planner)).some(({ accountId }) => accountId === person.accountId)).toBe(false);
    }
    const guide = await addPerson('tour_guide');
    const refusal = await whileChanging(sql`UPDATE accounts SET status = 'inactive' WHERE id = ${guide.accountId}`, () =>
      assignGuide(planner, { departureId, guideId: guide.accountId }),
    );
    expect(refusal).toMatch(/somebody who works here/);
  });

  it('see and lead only their own departures', async () => {
    const planner = await manager();
    const [guide, other] = [await addPerson('tour_guide'), await addPerson('tour_guide')];
    const departureId = await addTour({ guide, days: '1' });
    expect((await listOwnDepartures(guide)).map(({ id }) => id)).toEqual([departureId]);
    expect(await listOwnDepartures(other)).toEqual([]);
    expect(await departureIdsOfGuide(database(), guide.accountId)).toEqual([departureId]);
    for (const person of [other, planner]) {
      expect(await refusalOf(() => informGroup(person, { departureId, text: 'Hello' }))).toMatch(/Only the guide/);
      expect(await refusalOf(() => daysLater(60, () => completeDeparture(person, { departureId })))).toMatch(/Only the guide/);
    }
    const without = await addTour({ days: '1' });
    expect(await refusalOf(() => informGroup(guide, { departureId: without, text: 'Hello' }))).toMatch(/no guide yet/);
  });

  it('finish a tour from its last day on', async () => {
    const guide = await addPerson('tour_guide');
    const departureId = await addTour({ guide, inDays: 5, days: '2' });
    await daysLater(5, async () => expect(await refusalOf(() => completeDeparture(guide, { departureId }))).toMatch(/ends on/));
    await daysLater(6, () => completeDeparture(guide, { departureId }));
    expect(await listOwnDepartures(guide)).toEqual([]);
  });
});

describe('seats', () => {
  it('go to one person when there is one left', async () => {
    const departureId = await addTour({ seats: 3 });
    await take(departureId, 2);
    expect(await refusalOf(() => take(departureId, 2))).toMatch(/Only 1 seats/);
    const both = await Promise.allSettled([take(departureId, 1), take(departureId, 1)]);
    expect(both.filter((one) => one.status === 'fulfilled')).toHaveLength(1);
    expect(await refusalOf(() => take(departureId, 1))).toMatch(/full/);
    await change((tx) => releaseSeats(tx, departureId, 1));
    await take(departureId, 1);
    await expect(change((tx) => releaseSeats(tx, departureId, 4))).rejects.toThrow();
  });

  it('are taken only on an open departure that has not left', async () => {
    const planner = await manager();
    const serviceId = await addTrip();
    const departureId = await addTour({ serviceId, inDays: 3 });
    expect(await bookableDepartures(serviceId)).toHaveLength(1);
    await openDeparture(planner, { departureId, open: 'no' });
    expect((await outcomeOf(() => openDeparture(planner, { departureId, open: 'no' }))).changed).toEqual([]);
    expect(await refusalOf(() => take(departureId, 1))).toMatch(/cannot be booked/);
    expect(await bookableDepartures(serviceId)).toHaveLength(0);
    await openDeparture(planner, { departureId, open: 'yes' });
    await daysLater(3, async () => {
      expect(await refusalOf(() => take(departureId, 1))).toMatch(/cannot be booked/);
      expect(await bookableDepartures(serviceId)).toHaveLength(0);
    });
    expect((await departuresByIds(database(), [departureId, null])).size).toBe(1);
    expect((await departuresByIds(database(), [null])).size).toBe(0);
    await refusalOf(() => change((tx) => lockDeparture(tx, 999_999)));
  });
});
