'use server';

import { cancelOwnTrip, requestChange } from '@/modules/bookings';
import { sendProof } from '@/modules/payment-proofs';
import type { FormState } from '@/ui/form';
import { answer, bytesOf } from '../_lib/form';
import { requireActor } from '../_lib/session';

export async function cancelOwnTripAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, ({ bookingId }) => cancelOwnTrip(actor, { bookingId }));
}

export async function requestChangeAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, ({ bookingId, kind, departureId, startsOn, reason }) =>
    requestChange(actor, { bookingId, kind, departureId, startsOn, reason }),
  );
}

export async function sendProofAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, async ({ invoiceId, amount, reference, file }) =>
    sendProof(actor, { invoiceId, amount, reference, file: await bytesOf(file) }),
  );
}
