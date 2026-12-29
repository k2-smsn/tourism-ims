import { and, isNotNull } from 'drizzle-orm';
import { record, theSystem } from '@/modules/audit';
import { addDays, today, type Day } from '@/platform/clock';
import { change } from '@/platform/database';
import { plural } from '@/platform/words';
import { ofTripOverBy } from './reading';
import { bookings, requests } from './tables';

// WHAT IS DELETED AFTER A TRIP
// A trip itself is kept. What people told the office about themselves is deleted, here and in the modules that own it.

// How many days it is kept after the last day of a trip, or after the trip was cancelled.
export const DAYS_KEPT = 30;

export const lastDayToForget = (): Day => addDays(today(), -DAYS_KEPT);

// People write anything into a note or a reason, such as an illness. Returns the number of trips that had something to
// delete.
export async function forgetOldNotes(): Promise<number> {
  const day = lastDayToForget();
  return change(async (tx) => {
    const notes = await tx
      .update(bookings)
      .set({ note: null })
      .where(and(isNotNull(bookings.note), ofTripOverBy(tx, bookings.id, day)))
      .returning({ id: bookings.id });
    const reasons = await tx
      .update(requests)
      .set({ reason: null })
      .where(and(isNotNull(requests.reason), ofTripOverBy(tx, requests.bookingId, day)))
      .returning({ id: requests.bookingId });
    const trips = new Set([...notes, ...reasons].map(({ id }) => id)).size;
    if (trips > 0) {
      record(tx, theSystem, {
        action: 'Delete notes',
        subject: 'Bookings',
        summary: `Notes and reasons of ${plural(trips, 'trip')}, because each was over for ${DAYS_KEPT} days`,
      });
    }
    return trips;
  });
}
