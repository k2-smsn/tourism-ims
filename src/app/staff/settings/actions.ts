'use server';

import { changeSetting } from '@/modules/settings';
import type { FormState } from '@/ui/form';
import { answer } from '../../_lib/form';
import { requireActor } from '../../_lib/session';

export async function changeSettingAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, ({ key, value }) => changeSetting(actor, { key, value }));
}
