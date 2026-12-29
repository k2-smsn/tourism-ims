'use server';

import { redirect } from 'next/navigation';
import { bookTrip } from '@/modules/bookings';
import { askForQuotation } from '@/modules/quotations';
import type { FormState } from '@/ui/form';
import { answer } from '../../../_lib/form';
import { requireActor } from '../../../_lib/session';

export async function bookTripAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, async ({ serviceId, price, departureId, startsOn, people, note }) => {
    const id = await bookTrip(actor, { serviceId, price, departureId, startsOn, people, note });
    redirect(`/my-trips/${id}?new=yes`);
  });
}

export async function askForQuotationAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, async ({ serviceId, startsOn, days, people, wishes }) => {
    const id = await askForQuotation(actor, { serviceId, startsOn, days, people, wishes });
    redirect(`/my-trips/quotations/${id}`);
  });
}
