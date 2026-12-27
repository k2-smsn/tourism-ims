'use server';

import { redirect } from 'next/navigation';
import { addCustomer, editCustomer } from '@/modules/customers';
import type { FormState } from '@/ui/form';
import { answer } from '../../_lib/form';
import { requireActor } from '../../_lib/session';

export async function addCustomerAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, async ({ name, email, phone, address, note }) => {
    const id = await addCustomer(actor, { name, email, phone, address, note });
    redirect(`/staff/customers?id=${id}`);
  });
}

export async function editCustomerAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, ({ customerId, name, email, phone, address, note }) =>
    editCustomer(actor, { customerId, name, email, phone, address, note }),
  );
}
