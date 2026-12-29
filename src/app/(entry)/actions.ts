'use server';

import { redirect } from 'next/navigation';
import { choosePassword, findActor, finishSignUp, requestPasswordLink, requestSignUp, signIn, signOut } from '@/modules/identity';
import type { FormState } from '@/ui/form';
import { answer } from '../_lib/form';
import { homeOf } from '../_lib/places';
import { forgetSession, keepBrowser, saveSession, sessionCode, signedIn, visitor } from '../_lib/session';

async function enter(code: string, tripId?: unknown): Promise<never> {
  await saveSession(code);
  const actor = await findActor(code, (await visitor()).address);
  if (actor) await keepBrowser(actor.accountId);
  // Somebody who came to book goes on with that trip. Only a number is taken over, so no other address can be put in.
  if (actor?.permissions.has('trips.own') && typeof tripId === 'string' && /^[1-9]\d{0,14}$/.test(tripId)) redirect(`/trips/${tripId}/book`);
  redirect(actor ? homeOf(actor) : '/sign-in');
}

export async function signInAction(_: FormState, form: FormData): Promise<FormState> {
  return answer(form, async ({ email, password, trip }) => enter(await signIn(await visitor(), { email, password }), trip));
}

export async function signOutAction(): Promise<void> {
  const actor = await signedIn();
  if (actor) await signOut(actor, await sessionCode());
  await forgetSession();
  redirect('/sign-in');
}

export async function requestSignUpAction(_: FormState, form: FormData): Promise<FormState> {
  return answer(form, async ({ email }) => {
    await requestSignUp(await visitor(), { email });
    redirect('/sign-up?sent=yes');
  });
}

export async function finishSignUpAction(_: FormState, form: FormData): Promise<FormState> {
  return answer(form, async ({ link, name, password, agreed }) =>
    enter(await finishSignUp(await visitor(), { link, name, password, agreed })),
  );
}

export async function requestPasswordLinkAction(_: FormState, form: FormData): Promise<FormState> {
  return answer(form, async ({ email }) => {
    await requestPasswordLink(await visitor(), { email });
    redirect('/forgot-password?sent=yes');
  });
}

export async function choosePasswordAction(_: FormState, form: FormData): Promise<FormState> {
  return answer(form, async ({ link, password }) => {
    await keepBrowser(await choosePassword(await visitor(), { link, password }));
    redirect('/sign-in?notice=password');
  });
}
