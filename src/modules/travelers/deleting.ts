import { eq, inArray } from 'drizzle-orm';
import { record, theSystem } from '@/modules/audit';
import { bookingsByIds, lockBooking, type Booking } from '@/modules/bookings';
import { dayOf, daysBetween, today } from '@/platform/clock';
import { change, database } from '@/platform/database';
import { removeFile } from '@/platform/files';
import { plural } from '@/platform/words';
import { documents, travelers } from './tables';

// How many days the files of an ID, passport or visa are kept after the trip, or after it was cancelled.
export const DAYS_KEPT = 30;

function keptLongEnough({ endsOn, cancelledAt }: Booking): boolean {
  const cancelledOn = cancelledAt && dayOf(cancelledAt);
  return daysBetween(cancelledOn && cancelledOn < endsOn ? cancelledOn : endsOn, today()) >= DAYS_KEPT;
}

// Deletes the documents of one trip. The files go first. When one of them cannot be deleted, its record stays and the
// next run tries again, so no file is left behind that nobody knows about.
async function deleteDocumentsOf(bookingId: number): Promise<number> {
  return change(async (tx) => {
    // The trip may have been moved to a later day in the meantime.
    if (!keptLongEnough(await lockBooking(tx, bookingId))) return 0;
    const old = await tx
      .select({ id: documents.id, fileKey: documents.fileKey })
      .from(documents)
      .innerJoin(travelers, eq(travelers.id, documents.travelerId))
      .where(eq(travelers.bookingId, bookingId));
    if (old.length === 0) return 0;
    for (const { fileKey } of old) await removeFile(fileKey);
    await tx.delete(documents).where(inArray(documents.id, old.map(({ id }) => id)));
    record(tx, theSystem, {
      action: 'Delete travel documents',
      subject: 'Bookings',
      subjectId: bookingId,
      summary: `Booking ${bookingId}: ${plural(old.length, 'document')}, because the trip was over for ${DAYS_KEPT} days`,
    });
    return old.length;
  });
}

export async function deleteOldDocuments(): Promise<number> {
  const from = database();
  const holding = await from
    .select({ id: travelers.bookingId })
    .from(documents)
    .innerJoin(travelers, eq(travelers.id, documents.travelerId))
    .groupBy(travelers.bookingId);
  const trips = await bookingsByIds(from, holding.map(({ id }) => id));
  let deleted = 0;
  const failures: unknown[] = [];
  for (const trip of [...trips.values()].filter(keptLongEnough)) {
    try {
      deleted += await deleteDocumentsOf(trip.id);
    } catch (error) {
      // One file that cannot be deleted does not keep the files of other trips.
      failures.push(error);
    }
  }
  if (failures.length > 0) throw new AggregateError(failures, `The documents of ${plural(failures.length, 'trip')} could not be deleted.`);
  return deleted;
}
