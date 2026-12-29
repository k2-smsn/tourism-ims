'use server';

import { redirect } from 'next/navigation';
import { acceptQuotation, declineQuotation } from '@/modules/quotations';
import type { FormState } from '@/ui/form';
import { answer } from '../../_lib/form';
import { requireActor } from '../../_lib/session';

export async function acceptQuotationAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, async ({ quotationId, validUntil }) => {
    const id = await acceptQuotation(actor, { quotationId, validUntil });
    redirect(actor.permissions.has('trips.own') ? `/my-trips/${id}` : `/staff/bookings?id=${id}`);
  });
}

export async function declineQuotationAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, ({ quotationId, reason }) => declineQuotation(actor, { quotationId, reason }));
}
