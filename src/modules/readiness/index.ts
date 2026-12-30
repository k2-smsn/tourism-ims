import { requireOneOf, requirePermission, type Actor } from '@/modules/access';
import { bookingsByIds, comingBookings, isActive, type BookingView } from '@/modules/bookings';
import { departuresByIds } from '@/modules/departures';
import { ordersOfBookings } from '@/modules/orders';
import { travelersOfBookings } from '@/modules/travelers';
import { today } from '@/platform/clock';
import { database, type Queries } from '@/platform/database';
import { pageOf, type Pages } from '@/platform/lists';
import { judge, type Readiness, type ReadinessState } from './judge';

export { PASSPORT_MONTHS, type Check, type CheckName, type Readiness, type ReadinessState } from './judge';

// Answers whether a trip can leave, and who has to act when it cannot. This module only reads.

async function judgeAll(from: Queries, bookings: BookingView[]): Promise<Map<number, Readiness>> {
  const ids = bookings.map((booking) => booking.id);
  const travelers = await travelersOfBookings(from, ids);
  const orders = await ordersOfBookings(from, ids);
  const departures = await departuresByIds(from, bookings.map((booking) => booking.departureId));
  return new Map(
    bookings.map((booking) => [
      booking.id,
      judge({
        booking,
        travelers: travelers.get(booking.id) ?? [],
        order: orders.get(booking.id) ?? null,
        hasGuide: Boolean(departures.get(booking.departureId ?? 0)?.guideId),
      }),
    ]),
  );
}

// The readiness of one trip. It is null when there is nothing left to prepare, or when the trip is not theirs.
export async function readinessOf(actor: Actor, bookingId: number): Promise<Readiness | null> {
  requireOneOf(actor, 'trips.own', 'bookings.view');
  const booking = (await bookingsByIds(database(), [bookingId])).get(bookingId);
  const allowed = actor.permissions.has('bookings.view') || booking?.customer.accountId === actor.accountId;
  // A trip that ended has nothing left to prepare, also when nobody finished it yet.
  if (!allowed || !booking || !isActive(booking) || booking.endsOn < today()) return null;
  return (await judgeAll(database(), [booking])).get(bookingId) ?? null;
}

// Every trip that is not over, for the reminders. It does not check a person, because no person asks.
export async function comingReadiness(from: Queries): Promise<{ booking: BookingView; readiness: Readiness }[]> {
  const bookings = await comingBookings(from);
  const found = await judgeAll(from, bookings);
  return bookings.flatMap((booking) => {
    const readiness = found.get(booking.id);
    return readiness ? [{ booking, readiness }] : [];
  });
}

export type ComingTrip = BookingView & { readiness: Readiness };

// The trips that leave next, with a count for each state.
export async function listComingTrips(
  actor: Actor,
  filter: { state?: string; page?: number },
): Promise<Pages & { trips: ComingTrip[]; counts: Record<ReadinessState, number> }> {
  requirePermission(actor, 'bookings.view');
  const all = (await comingReadiness(database())).map(({ booking, readiness }) => ({ ...booking, readiness }));
  const counts = { ready: 0, needs_work: 0, at_risk: 0 };
  for (const trip of all) counts[trip.readiness.state] += 1;
  const shown = filter.state ? all.filter((trip) => trip.readiness.state === filter.state) : all;
  const { limit, offset, ...place } = pageOf(shown.length, filter.page);
  return { ...place, trips: shown.slice(offset, offset + limit), counts };
}
