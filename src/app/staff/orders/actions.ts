'use server';

import { addTask, assignOrder, completeOrder, finishTask, holdOrder, reopenTask, resumeOrder, skipTask } from '@/modules/orders';
import type { FormState } from '@/ui/form';
import { answer } from '../../_lib/form';
import { requireActor } from '../../_lib/session';

export async function assignOrderAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, ({ orderId, accountId }) => assignOrder(actor, { orderId, accountId }));
}

export async function finishTaskAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, ({ taskId, supplierId, reference }) => finishTask(actor, { taskId, supplierId, reference }));
}

export async function skipTaskAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, ({ taskId, reason }) => skipTask(actor, { taskId, reason }));
}

export async function reopenTaskAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, ({ taskId }) => reopenTask(actor, { taskId }));
}

export async function addTaskAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, ({ orderId, kind, title, dueOn }) => addTask(actor, { orderId, kind, title, dueOn }));
}

export async function holdOrderAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, ({ orderId, reason }) => holdOrder(actor, { orderId, reason }));
}

export async function resumeOrderAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, ({ orderId }) => resumeOrder(actor, { orderId }));
}

export async function completeOrderAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, ({ orderId }) => completeOrder(actor, { orderId }));
}
