'use server';

import { checkProof } from '@/modules/payment-proofs';
import type { FormState } from '@/ui/form';
import { answer } from '../../_lib/form';
import { requireActor } from '../../_lib/session';

export async function checkProofAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, ({ proofId, decision, reason }) => checkProof(actor, { proofId, decision, reason }));
}
