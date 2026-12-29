'use server';

import { redirect } from 'next/navigation';
import { answerRequest, bookForCustomer, cancelBooking, confirmBooking, moveBooking } from '@/modules/bookings';
import type { FormState } from '@/ui/form';
import { answer } from '../../_lib/form';
import { requireActor } from '../../_lib/session';

export async function bookForCustomerAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, async ({ customerId, serviceId, price, departureId, startsOn, people, note }) => {
    const id = await bookForCustomer(actor, { customerId, serviceId, price, departureId, startsOn, people, note });
    redirect(`/staff/bookings?id=${id}`);
  });
}

export async function confirmBookingAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, ({ bookingId, reason }) => confirmBooking(actor, { bookingId, reason }));
}

export async function moveBookingAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, ({ bookingId, departureId, startsOn, fee }) => moveBooking(actor, { bookingId, departureId, startsOn, fee }));
}

export async function cancelBookingAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, ({ bookingId, by, reason }) => cancelBooking(actor, { bookingId, by, reason }));
}

export async function answerRequestAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, ({ requestId, decision, answer: note, fee }) => answerRequest(actor, { requestId, decision, answer: note, fee }));
}
