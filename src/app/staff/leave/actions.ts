'use server';

import { answerLeave, cancelLeave, requestLeave } from '@/modules/employees';
import type { FormState } from '@/ui/form';
import { answer } from '../../_lib/form';
import { requireActor } from '../../_lib/session';

export async function requestLeaveAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, ({ from, to, reason }) => requestLeave(actor, { from, to, reason }));
}

export async function cancelLeaveAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, ({ leaveId }) => cancelLeave(actor, { leaveId }));
}

export async function answerLeaveAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, ({ leaveId, decision, answer: note }) => answerLeave(actor, { leaveId, decision, answer: note }));
}
