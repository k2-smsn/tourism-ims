import { and, isNotNull, isNull, lt, lte, or } from 'drizzle-orm';
import { record, theSystem } from '@/modules/audit';
import { DAYS_KEPT, lastDayToForget, ofTripOverBy } from '@/modules/bookings';
import { endOf } from '@/platform/clock';
import { change } from '@/platform/database';
import { plural } from '@/platform/words';
import { quotations } from './tables';

// Deletes what people wrote about themselves some time after the trip, or after the quotation was declined. An accepted one
// follows its trip, which can be moved or cancelled. The plan and the price stay. Returns how many had something to delete.
export async function forgetOldWishes(): Promise<number> {
  const day = lastDayToForget();
  return change(async (tx) => {
    const holding = or(isNotNull(quotations.wishes), isNotNull(quotations.declineReason));
    const neverBooked = and(isNull(quotations.bookingId), or(lte(quotations.endsOn, day), lt(quotations.declinedAt, endOf(day))));
    const old = await tx
      .update(quotations)
      .set({ wishes: null, declineReason: null })
      .where(and(holding, or(neverBooked, ofTripOverBy(tx, quotations.bookingId, day))))
      .returning({ id: quotations.id });
    if (old.length > 0) {
      record(tx, theSystem, {
        action: 'Delete wishes',
        subject: 'Quotations',
        summary: `Wishes and reasons of ${plural(old.length, 'quotation')}, because each was over for ${DAYS_KEPT} days`,
      });
    }
    return old.length;
  });
}
