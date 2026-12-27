'use server';

import { redirect } from 'next/navigation';
import { bookTrip } from '@/modules/bookings';
import type { FormState } from '@/ui/form';
import { answer } from '../../../_lib/form';
import { requireActor } from '../../../_lib/session';

export async function bookTripAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, async ({ serviceId, departureId, startsOn, people, note }) => {
    const id = await bookTrip(actor, { serviceId, departureId, startsOn, people, note });
    redirect(`/my-trips/${id}?new=yes`);
  });
}
