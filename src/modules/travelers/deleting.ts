import { and, eq, inArray, isNotNull } from 'drizzle-orm';
import { record, theSystem } from '@/modules/audit';
import { DAYS_KEPT, lastDayToForget, lockBooking, ofTripOverBy } from '@/modules/bookings';
import { change, database, type Queries } from '@/platform/database';
import { removeFile } from '@/platform/files';
import { oneByOne } from '@/platform/one-by-one';
import { plural } from '@/platform/words';
import { documents, travelers } from './tables';

// The trips that were over long enough and still have details, or only the one with this number.
const oldTrips = (from: Queries, bookingId?: number) =>
  from
    .select({ id: travelers.bookingId })
    .from(travelers)
    .where(and(isNotNull(travelers.birthdate), ofTripOverBy(from, travelers.bookingId, lastDayToForget()), bookingId ? eq(travelers.bookingId, bookingId) : undefined))
    .groupBy(travelers.bookingId);

// Deletes the details and documents of one trip. Only the names stay. The files go first. When one of them cannot be deleted,
// its record stays and the next run tries again, so no file is left behind that nobody knows about.
async function forgetDetailsOf(bookingId: number): Promise<number> {
  return change(async (tx) => {
    await lockBooking(tx, bookingId);
    // The trip may have been moved to a later day in the meantime.
    if ((await oldTrips(tx, bookingId)).length === 0) return 0;
    const old = await tx
      .select({ id: documents.id, fileKey: documents.fileKey })
      .from(documents)
      .innerJoin(travelers, eq(travelers.id, documents.travelerId))
      .where(eq(travelers.bookingId, bookingId));
    for (const { fileKey } of old) await removeFile(fileKey);
    await tx.delete(documents).where(inArray(documents.id, old.map(({ id }) => id)));
    const cleared = await tx
      .update(travelers)
      .set({ birthdate: null, passportNumber: null, passportExpiresOn: null, needs: null, emergencyContact: null })
      .where(and(eq(travelers.bookingId, bookingId), isNotNull(travelers.birthdate)))
      .returning({ id: travelers.id });
    if (cleared.length === 0) return 0;
    record(tx, theSystem, {
      action: 'Delete traveler details',
      subject: 'Bookings',
      subjectId: bookingId,
      summary: `Booking ${bookingId}: the details of ${plural(cleared.length, 'traveler')} and ${plural(old.length, 'document')}, because the trip was over for ${DAYS_KEPT} days`,
    });
    return 1;
  });
}

// Returns the number of trips that had something to delete.
export async function forgetOldDetails(): Promise<number> {
  const old = await oldTrips(database());
  return oneByOne(
    old.map(({ id }) => id),
    forgetDetailsOf,
    (count) => `The details of ${plural(count, 'trip')} could not be deleted.`,
  );
}
