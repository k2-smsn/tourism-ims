'use server';

import { addAppointment, cancelAppointment, completeAppointment, confirmAppointment, moveAppointment } from '@/modules/appointments';
import type { FormState } from '@/ui/form';
import { answer } from '../../_lib/form';
import { requireActor } from '../../_lib/session';

export async function addAppointmentAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, ({ customerId, day, hour, topic }) => addAppointment(actor, { customerId, day, hour, topic }));
}

export async function confirmAppointmentAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, ({ appointmentId }) => confirmAppointment(actor, { appointmentId }));
}

export async function moveAppointmentAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, ({ appointmentId, day, hour }) => moveAppointment(actor, { appointmentId, day, hour }));
}

export async function cancelAppointmentAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, ({ appointmentId, reason }) => cancelAppointment(actor, { appointmentId, reason }));
}

export async function completeAppointmentAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, ({ appointmentId }) => completeAppointment(actor, { appointmentId }));
}
