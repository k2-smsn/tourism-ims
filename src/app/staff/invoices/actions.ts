'use server';

import { addCharge, releaseRefund } from '@/modules/billing';
import type { FormState } from '@/ui/form';
import { answer } from '../../_lib/form';
import { requireActor } from '../../_lib/session';

export async function addChargeAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, ({ invoiceId, kind, label, amount }) => addCharge(actor, { invoiceId, kind, label, amount }));
}

export async function releaseRefundAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, ({ refundId, reference }) => releaseRefund(actor, { refundId, reference }));
}
