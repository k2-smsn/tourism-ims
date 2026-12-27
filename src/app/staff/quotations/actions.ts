'use server';

import { redirect } from 'next/navigation';
import { askForCustomer, sendQuotation } from '@/modules/quotations';
import type { FormState } from '@/ui/form';
import { answer } from '../../_lib/form';
import { requireActor } from '../../_lib/session';

export async function sendQuotationAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, ({ quotationId, amount, plan }) => sendQuotation(actor, { quotationId, amount, plan }));
}

export async function askForCustomerAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, async ({ customerId, serviceId, startsOn, days, people, wishes }) => {
    const id = await askForCustomer(actor, { customerId, serviceId, startsOn, days, people, wishes });
    redirect(`/staff/quotations?id=${id}`);
  });
}
