import { and, eq, inArray, isNotNull, or } from 'drizzle-orm';
import { record, theSystem } from '@/modules/audit';
import { bookingsByIds, lockBooking, type Booking } from '@/modules/bookings';
import { dayOf, daysBetween, today } from '@/platform/clock';
import { change, database } from '@/platform/database';
import { removeFile } from '@/platform/files';
import { plural } from '@/platform/words';
import { documents, travelers } from './tables';

// How many days a passport number and the files of an ID, passport or visa are kept after the trip, or after it was
// cancelled.
export const DAYS_KEPT = 30;

function keptLongEnough({ endsOn, cancelledAt }: Booking): boolean {
  const cancelledOn = cancelledAt && dayOf(cancelledAt);
  return daysBetween(cancelledOn && cancelledOn < endsOn ? cancelledOn : endsOn, today()) >= DAYS_KEPT;
}

// Deletes the documents and passport numbers of one trip. The files go first. When one of them cannot be deleted, its
// record stays and the next run tries again, so no file is left behind that nobody knows about.
async function forgetPassportsOf(bookingId: number): Promise<number> {
  return change(async (tx) => {
    // The trip may have been moved to a later day in the meantime.
    if (!keptLongEnough(await lockBooking(tx, bookingId))) return 0;
    const old = await tx
      .select({ id: documents.id, fileKey: documents.fileKey })
      .from(documents)
      .innerJoin(travelers, eq(travelers.id, documents.travelerId))
      .where(eq(travelers.bookingId, bookingId));
    for (const { fileKey } of old) await removeFile(fileKey);
    await tx.delete(documents).where(inArray(documents.id, old.map(({ id }) => id)));
    const cleared = await tx
      .update(travelers)
      .set({ passportNumber: null, passportExpiresOn: null })
      .where(and(eq(travelers.bookingId, bookingId), isNotNull(travelers.passportNumber)))
      .returning({ id: travelers.id });
    if (old.length === 0 && cleared.length === 0) return 0;
    record(tx, theSystem, {
      action: 'Delete travel documents',
      subject: 'Bookings',
      subjectId: bookingId,
      summary: `Booking ${bookingId}: ${plural(old.length, 'document')} and ${plural(cleared.length, 'passport number')}, because the trip was over for ${DAYS_KEPT} days`,
    });
    return 1;
  });
}

// Returns the number of trips that had something to delete.
export async function forgetOldPassports(): Promise<number> {
  const from = database();
  const holding = await from
    .select({ id: travelers.bookingId })
    .from(travelers)
    .leftJoin(documents, eq(documents.travelerId, travelers.id))
    .where(or(isNotNull(travelers.passportNumber), isNotNull(documents.id)))
    .groupBy(travelers.bookingId);
  const trips = await bookingsByIds(from, holding.map(({ id }) => id));
  let done = 0;
  const failures: unknown[] = [];
  for (const trip of [...trips.values()].filter(keptLongEnough)) {
    try {
      done += await forgetPassportsOf(trip.id);
    } catch (error) {
      // One file that cannot be deleted does not keep the files of other trips.
      failures.push(error);
    }
  }
  if (failures.length > 0) throw new AggregateError(failures, `The documents of ${plural(failures.length, 'trip')} could not be deleted.`);
  return done;
}
