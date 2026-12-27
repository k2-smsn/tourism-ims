import { and, asc, count, desc, eq, gte, inArray, lt, or, type SQL } from 'drizzle-orm';
import { requirePermission, type Actor } from '@/modules/access';
import { customerOf, customersByIds, type Customer } from '@/modules/customers';
import { accountNames } from '@/modules/identity';
import { today } from '@/platform/clock';
import { database, type Queries } from '@/platform/database';
import { readId } from '@/platform/input';
import { pageOf, type Pages } from '@/platform/lists';
import { appointments, type Appointment } from './tables';

export interface AppointmentView extends Appointment {
  customer: Customer;
  staff: string | null;
}

async function withNames(rows: Appointment[]): Promise<AppointmentView[]> {
  const customers = await customersByIds(database(), rows.map((row) => row.customerId));
  const names = await accountNames(database(), rows.map((row) => row.staffId));
  return rows.flatMap((row) => {
    const customer = customers.get(row.customerId);
    return customer ? [{ ...row, customer, staff: names.get(row.staffId ?? 0) ?? null }] : [];
  });
}

const open = inArray(appointments.status, ['pending', 'confirmed']);

export async function listAppointments(actor: Actor, filter: { show?: string; page?: number }): Promise<Pages & { appointments: AppointmentView[] }> {
  requirePermission(actor, 'appointments.view');
  const from = database();
  const past = filter.show === 'past';
  // A visit that was never finished stays in the list until somebody says how it ended.
  const shown: Record<string, SQL | undefined> = {
    coming: open,
    mine: and(open, eq(appointments.staffId, actor.accountId)),
    pending: eq(appointments.status, 'pending'),
    past: inArray(appointments.status, ['completed', 'cancelled']),
  };
  const where = shown[Object.hasOwn(shown, filter.show ?? '') ? (filter.show ?? '') : 'coming'];
  const [found] = await from.select({ total: count() }).from(appointments).where(where);
  const { limit, offset, ...place } = pageOf(found?.total ?? 0, filter.page);
  const order = past ? [desc(appointments.day), desc(appointments.hour)] : [asc(appointments.day), asc(appointments.hour)];
  const rows = await from.select().from(appointments).where(where).orderBy(...order, asc(appointments.id)).limit(limit).offset(offset);
  return { ...place, appointments: await withNames(rows) };
}

export async function findAppointment(actor: Actor, id: unknown): Promise<AppointmentView | null> {
  requirePermission(actor, 'appointments.view');
  const rows = await database().select().from(appointments).where(eq(appointments.id, readId(id, 'an appointment')));
  return (await withNames(rows))[0] ?? null;
}

export async function listOwnAppointments(actor: Actor): Promise<{ coming: AppointmentView[]; past: AppointmentView[] }> {
  requirePermission(actor, 'trips.own');
  const customer = await customerOf(database(), actor);
  const own = eq(appointments.customerId, customer.id);
  const isComing = and(open, gte(appointments.day, today()));
  const coming = await database().select().from(appointments).where(and(own, isComing)).orderBy(asc(appointments.day), asc(appointments.hour));
  const past = await database()
    .select()
    .from(appointments)
    .where(and(own, or(inArray(appointments.status, ['completed', 'cancelled']), lt(appointments.day, today()))))
    .orderBy(desc(appointments.day), desc(appointments.hour))
    .limit(20);
  return { coming: await withNames(coming), past: await withNames(past) };
}

export async function waitingAppointments(from: Queries): Promise<number> {
  const [found] = await from.select({ total: count() }).from(appointments).where(eq(appointments.status, 'pending'));
  return found?.total ?? 0;
}
