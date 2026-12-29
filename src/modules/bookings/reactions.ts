import { and, asc, eq, inArray, lt } from 'drizzle-orm';
import { record, theSystem, type Person } from '@/modules/audit';
import { balanceOf } from '@/modules/billing';
import { clock } from '@/platform/clock';
import { change, database, type Change } from '@/platform/database';
import { oneByOne } from '@/platform/one-by-one';
import { plural } from '@/platform/words';
import { cancel, closeRequests, confirm, lockBooking, nameOf } from './steps';
import { ACTIVE_STATUSES, bookings, isActive } from './tables';

// WHAT HAPPENS BY ITSELF

// The first payment confirms a booking, wherever the money came from.
export async function onInvoiceChanged(tx: Change, who: Person, { invoiceId }: { invoiceId: number }): Promise<void> {
  const [booking] = await tx.select().from(bookings).where(eq(bookings.invoiceId, invoiceId)).for('update');
  if (booking?.status !== 'pending' || !(await balanceOf(tx, invoiceId)).covered) return;
  await confirm(tx, who, booking, 'the down payment is covered');
}

export async function onDepartureCancelled(
  tx: Change,
  who: Person,
  { departureId, reason }: { departureId: number; reason: string },
): Promise<void> {
  const rows = await tx
    .select({ id: bookings.id })
    .from(bookings)
    .where(and(eq(bookings.departureId, departureId), inArray(bookings.status, ACTIVE_STATUSES)))
    .orderBy(asc(bookings.id));
  for (const { id } of rows) {
    const booking = await lockBooking(tx, id);
    if (!isActive(booking)) continue;
    await cancel(tx, who, booking, { refundPercent: 100, reason });
  }
}

// A booking ends when the work for it is finished.
export async function onOrderCompleted(tx: Change, who: Person, { bookingId }: { bookingId: number }): Promise<void> {
  const [booking] = await tx
    .update(bookings)
    .set({ status: 'completed' })
    .where(and(eq(bookings.id, bookingId), eq(bookings.status, 'confirmed')))
    .returning();
  if (!booking) throw new Error(`Booking ${bookingId} is not confirmed.`);
  await closeRequests(tx, bookingId, 'The trip was over before the office answered.');
  record(tx, who, { action: 'Complete booking', subject: 'Bookings', subjectId: bookingId, summary: await nameOf(tx, booking) });
}

async function release(id: number): Promise<number> {
  return change(async (tx) => {
    const booking = await lockBooking(tx, id);
    const { paid, waiting } = await balanceOf(tx, booking.invoiceId);
    if (booking.status !== 'pending' || paid > 0 || waiting > 0) return 0;
    await cancel(tx, theSystem, booking, { refundPercent: 100, reason: 'No payment arrived in time' });
    return 1;
  });
}

// Gives back the seats of bookings that nobody paid for in time. A booking with any payment stays for staff to decide.
export async function releaseUnpaidBookings(): Promise<number> {
  const late = and(eq(bookings.status, 'pending'), lt(bookings.heldUntil, clock.now()));
  const rows = await database().select({ id: bookings.id }).from(bookings).where(late).orderBy(asc(bookings.id));
  return oneByOne(rows, ({ id }) => release(id), (count) => `${plural(count, 'unpaid booking')} could not be released.`);
}
