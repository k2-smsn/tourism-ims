import { and, eq, inArray, sql } from 'drizzle-orm';
import { record, type Person } from '@/modules/audit';
import { bookingsByIds } from '@/modules/bookings';
import { standardTasks } from '@/modules/catalog';
import { addDays, daysBetween, today, type Day } from '@/platform/clock';
import type { Change } from '@/platform/database';
import { Refusal } from '@/platform/refusal';
import { orders, tasks } from './tables';

// WHAT HAPPENS BY ITSELF

// A task that should be done already is due today.
const notBeforeToday = (day: Day): Day => (day < today() ? today() : day);

// A confirmed trip gets its order, with the standard tasks of the service.
export async function onBookingConfirmed(tx: Change, who: Person, { bookingId }: { bookingId: number }): Promise<void> {
  const booking = (await bookingsByIds(tx, [bookingId])).get(bookingId);
  if (!booking) throw new Error(`Booking ${bookingId} is missing.`);
  const [order] = await tx.insert(orders).values({ bookingId }).returning();
  if (!order) throw new Error('The order was not saved.');
  const standard = await standardTasks(tx, booking.serviceId);
  if (standard.length > 0) {
    await tx.insert(tasks).values(
      standard.map(({ kind, title, daysBefore }) => ({ orderId: order.id, kind, title, dueOn: notBeforeToday(addDays(booking.startsOn, -daysBefore)) })),
    );
  }
  record(tx, who, { action: 'Open order', subject: 'Orders', subjectId: order.id, summary: `Order ${order.id}, ${booking.service.name}` });
}

// Open tasks move by as many days as the trip.
export async function onBookingMoved(tx: Change, _: Person, { bookingId, from, to }: { bookingId: number; from: Day; to: Day }): Promise<void> {
  const own = tx.select({ id: orders.id }).from(orders).where(eq(orders.bookingId, bookingId));
  await tx
    .update(tasks)
    .set({ dueOn: sql`greatest(${tasks.dueOn} + ${daysBetween(from, to)}::int, ${today()}::date)` })
    .where(and(inArray(tasks.orderId, own), eq(tasks.status, 'to_do')));
}

// Work that is finished stays finished.
export async function onBookingCancelled(tx: Change, who: Person, { bookingId }: { bookingId: number }): Promise<void> {
  const [order] = await tx
    .update(orders)
    .set({ status: 'cancelled', holdReason: null })
    .where(and(eq(orders.bookingId, bookingId), inArray(orders.status, ['open', 'on_hold'])))
    .returning();
  if (order) record(tx, who, { action: 'Cancel order', subject: 'Orders', subjectId: order.id, summary: `Order ${order.id}: the trip was cancelled` });
}

export async function onStaffLeavesRole(tx: Change, _: Person, { accountId, name, role }: { accountId: number; name: string; role: string }): Promise<void> {
  if (role !== 'travel_staff') return;
  const [open] = await tx.select().from(orders).where(and(eq(orders.assignedTo, accountId), inArray(orders.status, ['open', 'on_hold']))).limit(1);
  if (open) throw new Refusal(`${name} still works on an order. Assign it to somebody else first.`);
}
