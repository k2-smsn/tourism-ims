'use server';

import { editOwnProfile } from '@/modules/customers';
import { changePassword } from '@/modules/identity';
import type { FormState } from '@/ui/form';
import { answer } from '../_lib/form';
import { requireActor, sessionCode } from '../_lib/session';

export async function changePasswordAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, async ({ current, password }) => {
    await changePassword(actor, await sessionCode(), { current, password });
    return 'Your password is changed, and your other devices are signed out.';
  });
}

export async function editOwnProfileAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, ({ phone, address }) => editOwnProfile(actor, { phone, address }));
}
