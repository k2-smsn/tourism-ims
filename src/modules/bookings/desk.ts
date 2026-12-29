import { and, eq } from 'drizzle-orm';
import { requirePermission, type Actor } from '@/modules/access';
import { record } from '@/modules/audit';
import { announce } from '@/modules/events';
import { serviceById } from '@/modules/catalog';
import { change, database } from '@/platform/database';
import { optional, readChoice, readId, readText } from '@/platform/input';
import { Refusal } from '@/platform/refusal';
import { readWishes, type Wishes } from './own-trips';
import {
  cancel, confirm, createBooking, lockBooking, move, nameOf, readNewDay, refundShare, requireActive, requireNothingWaiting, type NewDay,
} from './steps';
import { bookings, requests, type Booking } from './tables';

// WHAT TRAVEL STAFF DO

export async function bookForCustomer(actor: Actor, input: Wishes & { customerId: unknown }): Promise<number> {
  requirePermission(actor, 'bookings.manage');
  const customerId = readId(input.customerId, 'a customer');
  return change(async (tx) => createBooking(tx, actor, { customerId, ...(await readWishes(tx, input)) }));
}

// For a customer who is trusted to pay later. The reason is kept in the audit trail.
export async function confirmBooking(actor: Actor, input: { bookingId: unknown; reason: unknown }): Promise<void> {
  requirePermission(actor, 'bookings.manage');
  const id = readId(input.bookingId, 'a booking');
  const reason = readText(input.reason, 'reason', 'reason', 300);
  await change(async (tx) => {
    const booking = await lockBooking(tx, id);
    if (booking.status !== 'pending') throw new Refusal(`This booking is already ${booking.status}.`);
    await confirm(tx, actor, booking, reason);
  });
}

// The new day is read before anything is held, because it says which departure has to be held too.
async function newDayOf(bookingId: number, input: NewDay) {
  const [booking] = await database().select().from(bookings).where(eq(bookings.id, bookingId));
  if (!booking) throw new Refusal('That booking does not exist.');
  return readNewDay(await serviceById(database(), booking.serviceId), input);
}

const readFee = (value: unknown) => optional(value, (given) => readChoice(given, ['yes'], 'fee', 'fee')) === 'yes';

export async function moveBooking(actor: Actor, input: NewDay & { bookingId: unknown; fee: unknown }): Promise<void> {
  requirePermission(actor, 'bookings.manage');
  const id = readId(input.bookingId, 'a booking');
  const day = await newDayOf(id, input);
  const withFee = readFee(input.fee);
  await change(async (tx) => {
    const booking = await lockBooking(tx, id, day.departureId);
    requireActive(booking);
    await move(tx, actor, booking, { ...day, withFee });
  });
}

// When the agency cancels, everything goes back. When the customer cancels, the days before travel decide.
const shareFor = (booking: Booking, by: 'customer' | 'agency') => (by === 'agency' ? 100 : refundShare(booking.startsOn));

export async function cancelBooking(actor: Actor, input: { bookingId: unknown; by: unknown; reason: unknown }): Promise<void> {
  requirePermission(actor, 'bookings.manage');
  const id = readId(input.bookingId, 'a booking');
  const by = readChoice(input.by, ['customer', 'agency'], 'by', 'one who cancels');
  const reason = readText(input.reason, 'reason', 'reason', 300);
  await change(async (tx) => {
    const booking = await lockBooking(tx, id);
    requireActive(booking);
    await requireNothingWaiting(tx, booking);
    await cancel(tx, actor, booking, { refundPercent: shareFor(booking, by), reason });
  });
}

export async function answerRequest(
  actor: Actor,
  input: { requestId: unknown; decision: unknown; answer: unknown; fee: unknown },
): Promise<void> {
  requirePermission(actor, 'bookings.manage');
  const id = readId(input.requestId, 'a request');
  const status = readChoice(input.decision, ['approved', 'rejected'], 'decision', 'answer');
  const answer = optional(input.answer, (value) => readText(value, 'answer', 'note', 300));
  const withFee = readFee(input.fee);
  if (status === 'rejected' && !answer) throw new Refusal('Say why, so the customer understands.', 'answer');
  await change(async (tx) => {
    const [found] = await tx.select().from(requests).where(eq(requests.id, id));
    if (!found) throw new Refusal('That request does not exist.');
    const booking = await lockBooking(tx, found.bookingId, found.departureId);
    const [request] = await tx
      .update(requests)
      .set({ status, answer })
      .where(and(eq(requests.id, id), eq(requests.status, 'pending')))
      .returning();
    if (!request) throw new Refusal('This request was already answered.');
    requireActive(booking);
    record(tx, actor, {
      action: 'Answer request',
      subject: 'Bookings',
      subjectId: booking.id,
      summary: `${await nameOf(tx, booking)}: the request to ${request.kind} was ${status}`,
    });
    if (status === 'rejected') {
      await announce(tx, actor, 'request declined', { bookingId: booking.id, kind: request.kind, answer: answer ?? '' });
      return;
    }
    if (request.kind === 'move') {
      const day = request.departureId ? { departureId: request.departureId, startsOn: null } : { departureId: null, startsOn: request.startsOn };
      await move(tx, actor, booking, { ...day, withFee });
      return;
    }
    await requireNothingWaiting(tx, booking);
    // The words of the customer stay in the request, because they can be private and the audit trail is kept for ever.
    await cancel(tx, actor, booking, { refundPercent: refundShare(booking.startsOn), reason: 'The customer asked for it' });
  });
}
