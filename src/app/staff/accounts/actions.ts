'use server';

import { changeRole, closeAccount, inviteStaff, reopenAccount, sendPasswordLink } from '@/modules/identity';
import type { FormState } from '@/ui/form';
import { answer } from '../../_lib/form';
import { requireActor } from '../../_lib/session';

export async function inviteStaffAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, async ({ name, email, role }) => void (await inviteStaff(actor, { name, email, role })));
}

export async function changeRoleAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, ({ accountId, role }) => changeRole(actor, { accountId, role }));
}

export async function sendPasswordLinkAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, ({ accountId }) => sendPasswordLink(actor, { accountId }));
}

export async function closeAccountAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, ({ accountId }) => closeAccount(actor, { accountId }));
}

export async function reopenAccountAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, ({ accountId }) => reopenAccount(actor, { accountId }));
}
