'use server';

import { addTraveler, checkDocument, editTraveler, removeTraveler, sendDocument } from '@/modules/travelers';
import type { FormState } from '@/ui/form';
import { answer, bytesOf } from '../_lib/form';
import { requireActor } from '../_lib/session';

export async function addTravelerAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, ({ bookingId, name, birthdate, passportNumber, passportExpiresOn, needs, emergencyContact }) =>
    addTraveler(actor, { bookingId, name, birthdate, passportNumber, passportExpiresOn, needs, emergencyContact }),
  );
}

export async function editTravelerAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, ({ travelerId, name, birthdate, passportNumber, passportExpiresOn, needs, emergencyContact }) =>
    editTraveler(actor, { travelerId, name, birthdate, passportNumber, passportExpiresOn, needs, emergencyContact }),
  );
}

export async function removeTravelerAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, ({ travelerId }) => removeTraveler(actor, { travelerId }));
}

export async function sendDocumentAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, async ({ travelerId, kind, file }) => sendDocument(actor, { travelerId, kind, file: await bytesOf(file) }));
}

export async function checkDocumentAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, ({ documentId, decision, reason }) => checkDocument(actor, { documentId, decision, reason }));
}
