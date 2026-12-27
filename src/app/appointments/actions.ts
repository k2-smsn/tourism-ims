'use server';

import { askForAppointment, cancelAppointment } from '@/modules/appointments';
import type { FormState } from '@/ui/form';
import { answer } from '../_lib/form';
import { requireActor } from '../_lib/session';

export async function askForAppointmentAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, ({ day, hour, topic }) => askForAppointment(actor, { day, hour, topic }));
}

export async function cancelOwnAppointmentAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, ({ appointmentId, reason }) => cancelAppointment(actor, { appointmentId, reason }));
}
