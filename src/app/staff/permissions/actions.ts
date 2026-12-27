'use server';

import { setPermission } from '@/modules/access';
import type { FormState } from '@/ui/form';
import { answer } from '../../_lib/form';
import { requireActor } from '../../_lib/session';

export async function setPermissionAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, ({ role, permission, allowed }) => setPermission(actor, { role, permission, allowed }));
}
