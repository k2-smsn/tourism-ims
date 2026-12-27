'use server';

import { redirect } from 'next/navigation';
import { addDeparture, assignGuide, cancelDeparture, changeSeats, completeDeparture, informGroup, openDeparture } from '@/modules/departures';
import type { FormState } from '@/ui/form';
import { answer } from '../../_lib/form';
import { requireActor } from '../../_lib/session';

export async function addDepartureAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, async ({ serviceId, startsOn, seats }) => {
    const id = await addDeparture(actor, { serviceId, startsOn, seats });
    redirect(`/staff/departures?id=${id}`);
  });
}

export async function changeSeatsAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, ({ departureId, seats }) => changeSeats(actor, { departureId, seats }));
}

export async function openDepartureAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, ({ departureId, open }) => openDeparture(actor, { departureId, open }));
}

export async function assignGuideAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, ({ departureId, guideId }) => assignGuide(actor, { departureId, guideId }));
}

export async function cancelDepartureAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, ({ departureId, reason }) => cancelDeparture(actor, { departureId, reason }));
}

export async function informGroupAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, ({ departureId, text }) => informGroup(actor, { departureId, text }));
}

export async function completeDepartureAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, ({ departureId }) => completeDeparture(actor, { departureId }));
}
