import { and, count, eq, gte, inArray, lte } from 'drizzle-orm';
import { requireOneOf, requirePermission, type Actor } from '@/modules/access';
import { record, type Person } from '@/modules/audit';
import { customerOf, customersByIds, lockCustomer } from '@/modules/customers';
import { isAway } from '@/modules/employees';
import { announce, type Events } from '@/modules/events';
import { lockStaffMember } from '@/modules/identity';
import { addDays, clock, momentAt, today, type Day } from '@/platform/clock';
import { change, isDuplicate, type Change } from '@/platform/database';
import { optional, readDay, readId, readText, readWhole } from '@/platform/input';
import { Refusal } from '@/platform/refusal';
import { showDate, showHour } from '@/platform/words';
import { appointments, type Appointment } from './tables';

// The hours at which a visit of 60 minutes can start. The office rests from noon to one, and on Sundays.
export const OFFICE_HOURS = [9, 10, 11, 13, 14, 15, 16];
export const FARTHEST_DAY = 90;
const MOST_OPEN = 3;

interface Moment {
  day: unknown;
  hour: unknown;
}

function readMoment(input: Moment): { day: Day; hour: number } {
  const day = readDay(input.day, 'day', 'day', addDays(today(), 1), addDays(today(), FARTHEST_DAY));
  if (new Date(day).getUTCDay() === 0) throw new Refusal('The office is closed on Sundays.', 'day');
  const hour = readWhole(input.hour, 'hour', 'hour', 0, 23);
  if (!OFFICE_HOURS.includes(hour)) throw new Refusal('Choose an hour from the list.', 'hour');
  return { day, hour };
}

const whenOf = ({ day, hour }: Pick<Appointment, 'day' | 'hour'>) => `${showDate(day)} at ${showHour(hour)}`;

// Two visits at the same hour are refused by the table itself, so it also holds when they come at the same moment.
async function withFreeHour<Result>(work: () => Promise<Result>): Promise<Result> {
  try {
    return await work();
  } catch (error) {
    if (isDuplicate(error)) throw new Refusal('There is already an appointment at this hour. Choose another one.', 'hour');
    throw error;
  }
}

async function nameOf(tx: Change, appointment: Pick<Appointment, 'customerId' | 'day' | 'hour'>): Promise<string> {
  const customer = (await customersByIds(tx, [appointment.customerId])).get(appointment.customerId);
  return `${customer?.name}, ${whenOf(appointment)}`;
}

// Holds the person who receives the customer, and makes sure that they are here on that day.
async function lockHost(tx: Change, accountId: number, day: Day): Promise<void> {
  const host = await lockStaffMember(tx, accountId, 'travel_staff');
  if (await isAway(tx, accountId, day, day)) throw new Refusal(`${host.name} is away on this day.`, 'day');
}

async function lockOpen(tx: Change, id: number): Promise<Appointment> {
  const [appointment] = await tx.select().from(appointments).where(eq(appointments.id, id)).for('update');
  if (!appointment) throw new Refusal('That appointment does not exist.');
  if (appointment.status !== 'pending' && appointment.status !== 'confirmed') throw new Refusal(`This appointment is ${appointment.status}.`);
  return appointment;
}

// ASKING

async function add(tx: Change, actor: Actor, values: Pick<Appointment, 'customerId' | 'day' | 'hour' | 'topic'> & Partial<Appointment>): Promise<Appointment> {
  const [appointment] = await tx.insert(appointments).values(values).returning();
  if (!appointment) throw new Error('The appointment was not saved.');
  record(tx, actor, { action: 'Add appointment', subject: 'Appointments', subjectId: appointment.id, summary: await nameOf(tx, values) });
  return appointment;
}

// Tells about a visit as it is after the change. The person who had it before may be somebody else.
async function tell(tx: Change, actor: Actor, visit: Appointment, change: Events['appointment changed']['change'], reason: string | null = null): Promise<void> {
  const { customerId, staffId, day, hour } = visit;
  await announce(tx, actor, 'appointment changed', { customerId, staffId, day, hour, change, reason });
}

export async function askForAppointment(actor: Actor, input: Moment & { topic: unknown }): Promise<void> {
  requirePermission(actor, 'trips.own');
  const moment = readMoment(input);
  const topic = readText(input.topic, 'topic', 'topic', 500);
  await withFreeHour(() =>
    change(async (tx) => {
      const customer = await lockCustomer(tx, (await customerOf(tx, actor)).id);
      const [open] = await tx
        .select({ total: count() })
        .from(appointments)
        .where(and(eq(appointments.customerId, customer.id), inArray(appointments.status, ['pending', 'confirmed']), gte(appointments.day, today())));
      if ((open?.total ?? 0) >= MOST_OPEN) throw new Refusal(`You already have ${MOST_OPEN} appointments. Cancel one of them first.`);
      await add(tx, actor, { customerId: customer.id, ...moment, topic });
    }),
  );
}

// Staff receive the customer themselves, so the appointment is confirmed at once.
export async function addAppointment(actor: Actor, input: Moment & { customerId: unknown; topic: unknown }): Promise<void> {
  requirePermission(actor, 'appointments.manage');
  const customerId = readId(input.customerId, 'a customer');
  const moment = readMoment(input);
  const topic = readText(input.topic, 'topic', 'topic', 500);
  await withFreeHour(() =>
    change(async (tx) => {
      await lockHost(tx, actor.accountId, moment.day);
      await lockCustomer(tx, customerId);
      await tell(tx, actor, await add(tx, actor, { customerId, ...moment, topic, status: 'confirmed', staffId: actor.accountId }), 'confirmed');
    }),
  );
}

// ANSWERING

// Whoever confirms an appointment receives the customer. It also works for one that a colleague has, when they cannot.
export async function confirmAppointment(actor: Actor, input: { appointmentId: unknown }): Promise<void> {
  requirePermission(actor, 'appointments.manage');
  const id = readId(input.appointmentId, 'an appointment');
  await withFreeHour(() =>
    change(async (tx) => {
      const [found] = await tx.select().from(appointments).where(eq(appointments.id, id));
      if (!found) throw new Refusal('That appointment does not exist.');
      await lockHost(tx, actor.accountId, found.day);
      const appointment = await lockOpen(tx, id);
      if (appointment.day !== found.day) throw new Refusal('This appointment was just moved. Please look at it again.');
      if (appointment.staffId === actor.accountId) throw new Refusal('You already have this appointment.');
      if (appointment.day < today()) throw new Refusal('This day has passed. Cancel the appointment or move it.');
      await tx.update(appointments).set({ status: 'confirmed', staffId: actor.accountId }).where(eq(appointments.id, id));
      record(tx, actor, { action: 'Confirm appointment', subject: 'Appointments', subjectId: id, summary: await nameOf(tx, appointment) });
      await tell(tx, actor, appointment, appointment.staffId === null ? 'confirmed' : 'taken over');
    }),
  );
}

export async function moveAppointment(actor: Actor, input: Moment & { appointmentId: unknown }): Promise<void> {
  requirePermission(actor, 'appointments.manage');
  const id = readId(input.appointmentId, 'an appointment');
  const moment = readMoment(input);
  await withFreeHour(() =>
    change(async (tx) => {
      await lockHost(tx, actor.accountId, moment.day);
      const appointment = await lockOpen(tx, id);
      if (appointment.day === moment.day && appointment.hour === moment.hour) throw new Refusal('The appointment is already at this time.', 'hour');
      await tx.update(appointments).set({ ...moment, moved: true, status: 'confirmed', staffId: actor.accountId }).where(eq(appointments.id, id));
      record(tx, actor, {
        action: 'Move appointment',
        subject: 'Appointments',
        subjectId: id,
        summary: await nameOf(tx, { ...appointment, ...moment }),
        before: { day: appointment.day, hour: appointment.hour },
        after: { ...moment },
      });
      await tell(tx, actor, { ...appointment, ...moment }, 'moved');
    }),
  );
}

// Customers cancel their own, and may leave out the reason. Staff have to give one, because the customer reads it.
export async function cancelAppointment(actor: Actor, input: { appointmentId: unknown; reason: unknown }): Promise<void> {
  requireOneOf(actor, 'trips.own', 'appointments.manage');
  const id = readId(input.appointmentId, 'an appointment');
  const cancelReason = optional(input.reason, (value) => readText(value, 'reason', 'reason', 300));
  await change(async (tx) => {
    const appointment = await lockOpen(tx, id);
    if (!actor.permissions.has('appointments.manage')) {
      if ((await customerOf(tx, actor)).id !== appointment.customerId) throw new Refusal('That appointment does not exist.');
    } else if (!cancelReason) {
      throw new Refusal('Say why, so the customer understands.', 'reason');
    }
    await tx.update(appointments).set({ status: 'cancelled', cancelReason }).where(eq(appointments.id, id));
    record(tx, actor, { action: 'Cancel appointment', subject: 'Appointments', subjectId: id, summary: await nameOf(tx, appointment) });
    await tell(tx, actor, appointment, 'cancelled', cancelReason);
  });
}

export async function completeAppointment(actor: Actor, input: { appointmentId: unknown }): Promise<void> {
  requirePermission(actor, 'appointments.manage');
  const id = readId(input.appointmentId, 'an appointment');
  await change(async (tx) => {
    const appointment = await lockOpen(tx, id);
    if (appointment.staffId !== actor.accountId) throw new Refusal('Only the person who has this appointment can finish it.');
    if (clock.now() < momentAt(appointment.day, `${String(appointment.hour).padStart(2, '0')}:00`)) throw new Refusal('This visit has not started yet.');
    await tx.update(appointments).set({ status: 'completed' }).where(eq(appointments.id, id));
    record(tx, actor, { action: 'Complete appointment', subject: 'Appointments', subjectId: id, summary: await nameOf(tx, appointment) });
  });
}

// WHAT HAPPENS BY ITSELF

const hasVisits = async (tx: Change, accountId: number, from: Day, to: Day) => {
  const mine = and(eq(appointments.staffId, accountId), eq(appointments.status, 'confirmed'), gte(appointments.day, from), lte(appointments.day, to));
  return (await tx.select().from(appointments).where(mine).limit(1)).length > 0;
};

export async function onStaffLeavesRole(tx: Change, _: Person, { accountId, name, role }: { accountId: number; name: string; role: string }): Promise<void> {
  if (role === 'travel_staff' && (await hasVisits(tx, accountId, today(), addDays(today(), FARTHEST_DAY)))) {
    throw new Refusal(`${name} still has appointments. Somebody else has to take them first.`);
  }
}

export async function onLeaveApproved(tx: Change, _: Person, { accountId, from, to }: { accountId: number; from: Day; to: Day }): Promise<void> {
  if (await hasVisits(tx, accountId, from, to)) {
    throw new Refusal('There are appointments on these days. Somebody else has to take them first.');
  }
}
