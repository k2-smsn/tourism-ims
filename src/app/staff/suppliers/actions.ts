'use server';

import { redirect } from 'next/navigation';
import { addSupplier, editSupplier, setSupplierOpen } from '@/modules/suppliers';
import type { FormState } from '@/ui/form';
import { answer } from '../../_lib/form';
import { requireActor } from '../../_lib/session';

export async function addSupplierAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, async ({ name, kind, contact, phone, email, note }) => {
    const id = await addSupplier(actor, { name, kind, contact, phone, email, note });
    redirect(`/staff/suppliers?id=${id}`);
  });
}

export async function editSupplierAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, ({ supplierId, name, kind, contact, phone, email, note }) =>
    editSupplier(actor, { supplierId, name, kind, contact, phone, email, note }),
  );
}

export async function setSupplierOpenAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, ({ supplierId, open }) => setSupplierOpen(actor, { supplierId, open }));
}
