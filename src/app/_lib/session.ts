import 'server-only';
import { cookies, headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { cache } from 'react';
import type { Actor, Permission } from '@/modules/access';
import { findActor, rememberBrowser, type Visitor } from '@/modules/identity';
import { environment } from '@/platform/environment';
import { noteSignIn } from '@/platform/examples';
import { BROWSER_NAMES, SESSION_NAMES } from './session-name';

const HALF_A_YEAR = 182 * 24 * 60 * 60;

const secure = () => environment.siteUrl.startsWith('https:');
const cookieName = () => (secure() ? SESSION_NAMES.secure : SESSION_NAMES.open);
const browserName = () => (secure() ? BROWSER_NAMES.secure : BROWSER_NAMES.open);
const closed = () => ({ httpOnly: true, secure: secure(), sameSite: 'lax', path: '/' }) as const;

export async function visitor(): Promise<Visitor> {
  const value = (await headers()).get(environment.visitorAddressHeader);
  return {
    // The nearest proxy adds the last address of the list. The ones before it can be made up by the visitor.
    address: value?.split(',').at(-1)?.trim().slice(0, 60) || 'unknown',
    browser: (await cookies()).get(browserName())?.value,
  };
}

// The browser stays known after signing out. That opens nothing, it only keeps strangers from locking the person out.
export async function keepBrowser(accountId: number): Promise<void> {
  const known = await rememberBrowser((await visitor()).browser, accountId);
  (await cookies()).set(browserName(), known, { ...closed(), maxAge: HALF_A_YEAR });
}

export async function sessionCode(): Promise<string> {
  return (await cookies()).get(cookieName())?.value ?? '';
}

export async function saveSession(code: string): Promise<void> {
  await noteSignIn();
  (await cookies()).set(cookieName(), code, closed());
}

export async function forgetSession(): Promise<void> {
  (await cookies()).set(cookieName(), '', { ...closed(), maxAge: 0 });
}

// Read once for each request, however many parts of the page ask.
export const signedIn = cache(async (): Promise<Actor | null> => {
  const code = await sessionCode();
  return code ? findActor(code, (await visitor()).address) : null;
});

export async function requireActor(): Promise<Actor> {
  return (await signedIn()) ?? redirect('/sign-in');
}

// Somebody without the permission sees the same page as for an address that does not exist.
export async function requirePageFor(...permissions: Permission[]): Promise<Actor> {
  const actor = await requireActor();
  if (!permissions.some((permission) => actor.permissions.has(permission))) notFound();
  return actor;
}
