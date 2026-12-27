import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import * as appointments from '@/modules/appointments';
import {
  addAppointment, askForAppointment, cancelAppointment, completeAppointment, confirmAppointment, findAppointment, listAppointments, listOwnAppointments,
  moveAppointment,
} from '@/modules/appointments';
import { answerLeave, requestLeave } from '@/modules/employees';
import { closeAccount } from '@/modules/identity';
import { attackActions, fitsText, madeUpId } from '../support/attacks';
import { comingDay, manager } from '../support/shop';
import { addPerson, daysLater, one, outcomeOf, refusalOf, whileChanging, type TestPerson } from '../support/world';

let desk: Promise<TestPerson> | undefined;
const staff = () => (desk ??= addPerson('travel_staff'));
// The first day from here that is not a Sunday.
const officeDay = (inDays: number): string => (new Date(comingDay(inDays)).getUTCDay() === 0 ? comingDay(inDays + 1) : comingDay(inDays));
const wish = (inDays = 7, hour = '10') => ({ day: officeDay(inDays), hour, topic: 'Plans for June' });
const newest = async () => Number((await one<{ id: string }>(sql`SELECT max(id) AS id FROM appointments`)).id);

async function asked(input = wish(), customer?: TestPerson): Promise<number> {
  await askForAppointment(customer ?? (await addPerson('customer')), input);
  return newest();
}
async function confirmed(person: TestPerson, input = wish()): Promise<number> {
  const appointmentId = await asked(input);
  await confirmAppointment(person, { appointmentId });
  return appointmentId;
}
const statusOf = async (id: number) => (await one<{ status: string }>(sql`SELECT status FROM appointments WHERE id = ${id}`)).status;

attackActions(
  'appointments',
  appointments,
  {
    listAppointments: { run: listAppointments, who: ['manager', 'travel_staff'], good: () => ({}), changes: [] },
    findAppointment: { run: (actor, { id }: { id: unknown }) => findAppointment(actor, id), who: ['manager', 'travel_staff'], good: async () => ({ id: await asked() }), changes: [], accepts: { id: madeUpId } },
    listOwnAppointments: { run: listOwnAppointments, who: ['customer'], good: () => ({}), changes: [] },
    askForAppointment: { run: askForAppointment, who: ['customer'], good: () => wish(), changes: ['appointments'], accepts: { topic: fitsText(500) } },
    addAppointment: {
      run: addAppointment,
      who: ['travel_staff'],
      good: async () => ({ ...wish(), customerId: (await addPerson('customer')).customerId }),
      changes: ['appointments', 'notifications'],
      accepts: { topic: fitsText(500) },
    },
    confirmAppointment: { run: confirmAppointment, who: ['travel_staff'], good: async () => ({ appointmentId: await asked() }), changes: ['appointments', 'notifications'] },
    moveAppointment: {
      run: moveAppointment,
      who: ['travel_staff'],
      good: async () => ({ appointmentId: await asked(), day: officeDay(9), hour: '14' }),
      changes: ['appointments', 'notifications'],
    },
    cancelAppointment: {
      run: cancelAppointment,
      who: ['travel_staff', 'customer'],
      // A customer cancels a visit that somebody has confirmed, so there is somebody to tell.
      good: async (actor) => {
        const appointmentId = await asked(wish(), actor.role === 'customer' ? (actor as TestPerson) : undefined);
        if (actor.role === 'customer') await confirmAppointment(await addPerson('travel_staff'), { appointmentId });
        return { appointmentId, reason: 'The office is closed' };
      },
      changes: ['appointments', 'notifications'],
      accepts: { reason: fitsText(300) },
    },
    completeAppointment: {
      run: (actor, input: Parameters<typeof completeAppointment>[1]) => daysLater(9, () => completeAppointment(actor, input)),
      who: ['travel_staff'],
      good: async (actor) => ({ appointmentId: await confirmed(actor as TestPerson) }),
      changes: ['appointments'],
    },
  },
  ['onLeaveApproved', 'onStaffLeavesRole', 'waitingAppointments'],
);

describe('the time of a visit', () => {
  it('is an office hour from tomorrow to 90 days ahead, and never on a Sunday', async () => {
    const customer = await addPerson('customer');
    for (const wrong of [{ hour: '8' }, { hour: '12' }, { hour: '17' }, { day: comingDay(0) }, { day: comingDay(91) }]) {
      await refusalOf(() => askForAppointment(customer, { ...wish(), ...wrong }));
    }
    const sunday = [1, 2, 3, 4, 5, 6, 7].map(comingDay).find((day) => new Date(day).getUTCDay() === 0);
    expect(await refusalOf(() => askForAppointment(customer, { ...wish(), day: sunday }))).toMatch(/closed on Sundays/);
  });

  it('is taken once, for the customer and for the person who receives them', async () => {
    const person = await addPerson('travel_staff');
    const customer = await addPerson('customer');
    await askForAppointment(customer, wish());
    expect(await refusalOf(() => askForAppointment(customer, wish()))).toMatch(/already an appointment/);
    const ids = [await asked(), await asked()];
    const both = await Promise.allSettled(ids.map((appointmentId) => confirmAppointment(person, { appointmentId })));
    expect(both.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
    const other = await asked(wish(7, '11'));
    expect(await refusalOf(() => moveAppointment(person, { appointmentId: other, day: officeDay(7), hour: '10' }))).toMatch(/already an appointment/);
  });

  it('is given to a customer three times, and again after one is cancelled', async () => {
    const customer = await addPerson('customer');
    const all = await Promise.allSettled(['9', '10', '11', '13', '14'].map((hour) => askForAppointment(customer, wish(7, hour))));
    expect(all.filter(({ status }) => status === 'fulfilled')).toHaveLength(3);
    const { coming } = await listOwnAppointments(customer);
    await cancelAppointment(customer, { appointmentId: coming[0]?.id, reason: '' });
    await askForAppointment(customer, wish(8, '15'));
    expect((await listOwnAppointments(customer)).past).toHaveLength(1);
  });
});

describe('an appointment', () => {
  it('belongs to one customer', async () => {
    const appointmentId = await asked();
    const stranger = await addPerson('customer');
    const { refusal, changed } = await outcomeOf(() => cancelAppointment(stranger, { appointmentId, reason: '' }));
    expect(refusal).toMatch(/does not exist/);
    expect(changed).toEqual([]);
    expect(await listOwnAppointments(stranger)).toEqual({ coming: [], past: [] });
  });

  it('can be taken over by a colleague, and is finished by the person who has it', async () => {
    const [first, second] = [await addPerson('travel_staff'), await addPerson('travel_staff')];
    const appointmentId = await confirmed(first);
    expect(await refusalOf(() => confirmAppointment(first, { appointmentId }))).toMatch(/already have/);
    await confirmAppointment(second, { appointmentId });
    expect(await refusalOf(() => completeAppointment(second, { appointmentId }))).toMatch(/not started yet/);
    await daysLater(9, async () => {
      expect(await refusalOf(() => completeAppointment(first, { appointmentId }))).toMatch(/Only the person/);
      await completeAppointment(second, { appointmentId });
      for (const work of [
        () => completeAppointment(second, { appointmentId }),
        () => cancelAppointment(second, { appointmentId, reason: 'No' }),
        () => confirmAppointment(first, { appointmentId }),
        () => moveAppointment(first, { appointmentId, day: officeDay(20), hour: '9' }),
      ]) {
        expect(await refusalOf(work)).toMatch(/is completed/);
      }
    });
  });

  it('is moved to another time, and then confirmed', async () => {
    const person = await staff();
    const appointmentId = await asked(wish(20, '9'));
    expect(await refusalOf(() => moveAppointment(person, { appointmentId, day: officeDay(20), hour: '9' }))).toMatch(/already at this time/);
    await moveAppointment(person, { appointmentId, day: officeDay(21), hour: '16' });
    expect(await one(sql`SELECT day::text, hour, status, moved FROM appointments WHERE id = ${appointmentId}`)).toEqual({
      day: officeDay(21), hour: 16, status: 'confirmed', moved: true,
    });
  });

  it('is not confirmed after its day, but still moved or cancelled', async () => {
    const appointmentId = await asked();
    await daysLater(10, async () => {
      expect(await refusalOf(async () => confirmAppointment(await staff(), { appointmentId }))).toMatch(/has passed/);
      await cancelAppointment(await staff(), { appointmentId, reason: 'Nobody came' });
    });
  });

  it('needs a reason only when staff cancel it', async () => {
    const appointmentId = await asked();
    expect(await refusalOf(async () => cancelAppointment(await staff(), { appointmentId, reason: ' ' }))).toMatch(/Say why/);
    expect(await statusOf(appointmentId)).toBe('pending');
  });

  it('is listed by what it needs', async () => {
    const person = await addPerson('travel_staff');
    const [waiting, mine] = [await asked(wish(1, '9')), await confirmed(person, wish(1, '10'))];
    const has = async (show: string | undefined, id: number) => (await listAppointments(person, { show })).appointments.some((one) => one.id === id);
    expect([await has('pending', waiting), await has('pending', mine)]).toEqual([true, false]);
    expect([await has('mine', waiting), await has('mine', mine)]).toEqual([false, true]);
    expect([await has(undefined, mine), await has('king', mine), await has('past', mine)]).toEqual([true, true, false]);
    await cancelAppointment(person, { appointmentId: mine, reason: 'Ill' });
    expect(await has('past', mine)).toBe(true);
  });
});

describe('the person who receives', () => {
  it('is not away on that day, and does not go on leave with a visit', async () => {
    const person = await addPerson('travel_staff');
    const leave = async (from: string) => {
      await requestLeave(person, { from, to: from, reason: 'Rest' });
      return Number((await one<{ id: string }>(sql`SELECT max(id) AS id FROM leaves`)).id);
    };
    await answerLeave(await manager(), { leaveId: await leave(officeDay(30)), decision: 'approved', answer: '' });
    const appointmentId = await asked(wish(30));
    expect(await refusalOf(() => confirmAppointment(person, { appointmentId }))).toMatch(/is away/);
    expect(await refusalOf(() => moveAppointment(person, { appointmentId, day: officeDay(30), hour: '9' }))).toMatch(/is away/);
    const { customerId } = await addPerson('customer');
    expect(await refusalOf(() => addAppointment(person, { ...wish(30), customerId }))).toMatch(/is away/);
    await moveAppointment(person, { appointmentId, day: officeDay(40), hour: '9' });
    const second = await leave(officeDay(40));
    expect(await refusalOf(async () => answerLeave(await manager(), { leaveId: second, decision: 'approved', answer: '' }))).toMatch(/appointments on these days/);
  });

  it('gives the visits to somebody else before leaving', async () => {
    const [person, admin] = [await addPerson('travel_staff'), await addPerson('administrator')];
    const appointmentId = await confirmed(person, wish(12));
    expect(await refusalOf(() => closeAccount(admin, { accountId: person.accountId }))).toMatch(/still has appointments/);
    await confirmAppointment(await staff(), { appointmentId });
    await closeAccount(admin, { accountId: person.accountId });
  });
});

describe('two changes at the same moment', () => {
  it('are decided with what is true after the first one', async () => {
    const person = await addPerson('travel_staff');
    const first = await asked(wish(15));
    expect(await whileChanging(sql`UPDATE appointments SET status = 'cancelled' WHERE id = ${first}`, () => confirmAppointment(person, { appointmentId: first }))).toMatch(/is cancelled/);
    const second = await asked(wish(15, '14'));
    expect(await whileChanging(sql`UPDATE appointments SET day = ${officeDay(17)} WHERE id = ${second}`, () => confirmAppointment(person, { appointmentId: second }))).toMatch(/just moved/);
  });
});
