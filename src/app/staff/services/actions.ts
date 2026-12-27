'use server';

import { redirect } from 'next/navigation';
import { addService, addServiceTask, editService, publishService, removeServiceTask } from '@/modules/catalog';
import type { FormState } from '@/ui/form';
import { answer } from '../../_lib/form';
import { requireActor } from '../../_lib/session';

type Fields = Record<string, unknown>;
const details = ({ name, place, scene, summary, description, days, price, downPaymentPercent, documents }: Fields) => ({
  name, place, scene, summary, description, days, price, downPaymentPercent, documents,
});

export async function addServiceAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, async (fields) => {
    const id = await addService(actor, { ...details(fields), kind: fields.kind });
    redirect(`/staff/services?id=${id}`);
  });
}

export async function editServiceAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, (fields) => editService(actor, { ...details(fields), serviceId: fields.serviceId }));
}

export async function publishServiceAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, ({ serviceId, published }) => publishService(actor, { serviceId, published }));
}

export async function addServiceTaskAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, ({ serviceId, kind, title, daysBefore }) => addServiceTask(actor, { serviceId, kind, title, daysBefore }));
}

export async function removeServiceTaskAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, ({ taskId }) => removeServiceTask(actor, { taskId }));
}
