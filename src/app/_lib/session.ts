import 'server-only';
import { cookies, headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { cache } from 'react';
import type { Actor, Permission } from '@/modules/access';
import { findActor, type Visitor } from '@/modules/identity';
import { environment } from '@/platform/environment';

const secure = () => environment.siteUrl.startsWith('https:');
// A browser accepts a cookie with this prefix only from a secure page of this exact website.
const cookieName = () => (secure() ? '__Host-islaya' : 'islaya');

export async function visitor(): Promise<Visitor> {
  const value = (await headers()).get(environment.visitorAddressHeader);
  // The nearest proxy adds the last address of the list. The ones before it can be made up by the visitor.
  return { address: value?.split(',').at(-1)?.trim().slice(0, 60) || 'unknown' };
}

export async function sessionCode(): Promise<string> {
  return (await cookies()).get(cookieName())?.value ?? '';
}

export async function saveSession(code: string): Promise<void> {
  (await cookies()).set(cookieName(), code, { httpOnly: true, secure: secure(), sameSite: 'lax', path: '/' });
}

export async function forgetSession(): Promise<void> {
  (await cookies()).set(cookieName(), '', { httpOnly: true, secure: secure(), sameSite: 'lax', path: '/', maxAge: 0 });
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
