import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import * as employees from '@/modules/employees';
import { answerLeave, cancelLeave, isAway, listEmployees, listLeaveRequests, listOwnLeave, requestLeave } from '@/modules/employees';
import { database } from '@/platform/database';
import { attackActions, fitsText } from '../support/attacks';
import { comingDay } from '../support/shop';
import { addPerson, daysLater, one, outcomeOf, refusalOf, whileChanging, type TestPerson } from '../support/world';

const askers = ['travel_staff', 'accounting', 'tour_guide'] as const;
const dates = (from = 10, to = 12) => ({ from: comingDay(from), to: comingDay(to), reason: 'A wedding in the family' });

async function ask(person: TestPerson, from?: number, to?: number): Promise<number> {
  await requestLeave(person, dates(from, to));
  const { id } = await one<{ id: string }>(sql`SELECT max(id) AS id FROM leaves WHERE account_id = ${person.accountId}`);
  return Number(id);
}
const asked = async () => ask(await addPerson('tour_guide'));

attackActions(
  'employees',
  employees,
  {
    listEmployees: { run: listEmployees, who: ['manager'], good: () => ({}), changes: [] },
    listLeaveRequests: { run: listLeaveRequests, who: ['manager'], good: () => ({}), changes: [] },
    listOwnLeave: { run: listOwnLeave, who: askers, good: () => ({}), changes: [] },
    requestLeave: { run: requestLeave, who: askers, good: () => dates(), changes: ['leaves'], accepts: { reason: fitsText(300) } },
    cancelLeave: { run: cancelLeave, who: askers, good: async (actor) => ({ leaveId: await ask(actor as TestPerson) }), changes: ['leaves'] },
    answerLeave: {
      run: answerLeave,
      who: ['manager'],
      good: async () => ({ leaveId: await asked(), decision: 'approved', answer: 'Enjoy' }),
      changes: ['leaves', 'notifications'],
      optional: ['answer'],
      accepts: { answer: fitsText(300) },
    },
  },
  ['isAway', 'waitingLeave'],
);

describe('leave', () => {
  it('counts only after it is approved', async () => {
    const [guide, manager] = [await addPerson('tour_guide'), await addPerson('manager')];
    const leaveId = await ask(guide, 10, 12);
    expect(await isAway(database(), guide.accountId, comingDay(1), comingDay(30))).toBe(false);
    await answerLeave(manager, { leaveId, decision: 'approved', answer: '' });
    for (const [from, to, away] of [[1, 9, false], [1, 10, true], [11, 11, true], [12, 20, true], [13, 20, false]] as const) {
      expect(await isAway(database(), guide.accountId, comingDay(from), comingDay(to)), `${from} to ${to}`).toBe(away);
    }
    const mine = (await listEmployees(manager)).find(({ accountId }) => accountId === guide.accountId);
    expect(mine?.leaves).toHaveLength(1);
    expect(JSON.stringify(await listEmployees(manager))).not.toMatch(/customer/i);
  });

  it('is answered once, and a rejection needs a reason', async () => {
    const manager = await addPerson('manager');
    const leaveId = await asked();
    expect(await refusalOf(() => answerLeave(manager, { leaveId, decision: 'rejected', answer: '' }))).toMatch(/Say why/);
    const both = await Promise.allSettled(
      ['approved', 'rejected'].map((decision) => answerLeave(manager, { leaveId, decision, answer: 'Too busy' })),
    );
    expect(both.filter((one) => one.status === 'fulfilled')).toHaveLength(1);
    expect(await refusalOf(() => answerLeave(manager, { leaveId, decision: 'approved', answer: '' }))).toMatch(/already answered/);
  });

  it('is not approved when it is cancelled at the same moment', async () => {
    const manager = await addPerson('manager');
    const leaveId = await asked();
    const refusal = await whileChanging(sql`UPDATE leaves SET status = 'cancelled' WHERE id = ${leaveId}`, () =>
      answerLeave(manager, { leaveId, decision: 'approved', answer: '' }),
    );
    expect(refusal).toMatch(/already answered or cancelled/);
  });

  it('cannot overlap, even when asked twice at the same moment', async () => {
    const guide = await addPerson('tour_guide');
    const both = await Promise.allSettled([requestLeave(guide, dates()), requestLeave(guide, dates(12, 14))]);
    expect(both.filter((one) => one.status === 'fulfilled')).toHaveLength(1);
    expect(await refusalOf(() => requestLeave(guide, dates(9, 20)))).toMatch(/already asked/);
    await requestLeave(guide, dates(30, 31));
    expect(await listOwnLeave(guide)).toHaveLength(2);
  });

  it('has dates that make sense', async () => {
    const guide = await addPerson('tour_guide');
    for (const [from, to] of [[-1, 2], [5, 4], [5, 65], [366, 366]] as const) await refusalOf(() => requestLeave(guide, dates(from, to)));
    await refusalOf(() => requestLeave(guide, { ...dates(), from: '2027-02-30' }));
    expect((await outcomeOf(() => requestLeave(guide, dates(5, 64)))).refusal).toBeNull();
  });

  it('is cancelled only by its owner, before it starts', async () => {
    const [guide, other] = [await addPerson('tour_guide'), await addPerson('tour_guide')];
    const leaveId = await ask(guide, 3, 4);
    expect(await refusalOf(() => cancelLeave(other, { leaveId }))).toMatch(/not one of your/);
    await daysLater(3, async () => expect(await refusalOf(() => cancelLeave(guide, { leaveId }))).toMatch(/not started/));
    const refusal = await whileChanging(sql`UPDATE leaves SET status = 'rejected', answer = 'No' WHERE id = ${leaveId}`, () => cancelLeave(guide, { leaveId }));
    expect(refusal).toMatch(/not started/);
  });
});
