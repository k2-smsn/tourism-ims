import { Bell, Menu, UserRound } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Actor } from '@/modules/access';
import { roleNames } from '@/modules/access';
import { whatWaits, type Waiting } from '@/modules/notifications';
import { Button } from '@/ui/button';
import { signOutAction } from '../(entry)/actions';
import { homeOf, placesFor } from '../_lib/places';
import { NavLink } from './nav-link';
import { Brand } from './public-frame';

function MenuContent({ actor, waiting }: { actor: Actor; waiting: Waiting }) {
  return (
    <>
      <div className="grid content-start gap-6 lg:gap-4 lg:-mx-1 lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:px-1">
        {placesFor(actor).map(({ title, places }) => (
          <div key={title}>
            <p className="px-3 pb-1 text-sm font-semibold text-soft">{title}</p>
            <ul>
              {places.map(({ href, label, waits }) => (
                <li key={href}>
                  <NavLink href={href}>
                    {label}
                    <Count value={waits && waiting[waits]} />
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="border-t border-line pt-4">
        <NavLink href="/messages">
          <Bell aria-hidden size={20} className="shrink-0" />
          Messages
          <Count value={waiting.messages} />
        </NavLink>
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <NavLink href="/account">
              <UserRound aria-hidden size={20} className="shrink-0" />
              <span className="min-w-0">
                <span className="block truncate">{actor.name}</span>
                <span className="block truncate text-sm font-normal text-soft">{roleNames[actor.role]}</span>
              </span>
            </NavLink>
          </div>
          <form action={signOutAction}>
            <Button type="submit" look="quiet" size="small" className="px-3! text-sm!">
              Sign out
            </Button>
          </form>
        </div>
      </div>
    </>
  );
}

// How much waits for this person behind a link.
function Count({ value = 0 }: { value?: number }) {
  if (value === 0) return null;
  return (
    <span className="ml-auto min-w-6 rounded-full bg-ink px-2 text-center text-sm leading-6 text-page">
      {value > 99 ? '99+' : value}
      <span className="sr-only"> waiting</span>
    </span>
  );
}

export async function SignedInFrame({ actor, children }: { actor: Actor; children: ReactNode }) {
  const waiting = await whatWaits(actor);
  return (
    <div className="lg:grid lg:min-h-dvh lg:grid-cols-[18rem_1fr]">
      <aside className="hidden border-r border-line lg:block">
        <nav aria-label="Main" className="sticky top-0 flex h-dvh flex-col gap-4 p-5">
          <div className="px-3 pt-1">
            <Brand href={homeOf(actor)} />
          </div>
          <MenuContent actor={actor} waiting={waiting} />
        </nav>
      </aside>
      <header className="sticky top-0 z-20 border-b border-line bg-page/90 backdrop-blur-lg lg:hidden">
        <details className="group">
          <summary className="flex h-16 list-none items-center justify-between px-5 [&::-webkit-details-marker]:hidden">
            <span className="flex items-center gap-2 text-xl font-bold tracking-tight">Islaya</span>
            <span className="flex items-center gap-2 rounded-full bg-sunken px-4 py-2 font-semibold">
              <Menu aria-hidden size={18} /> Menu
              <Count value={waiting.messages} />
            </span>
          </summary>
          <nav aria-label="Main" className="grid max-h-[calc(100dvh-4rem)] gap-6 overflow-y-auto border-t border-line p-5">
            <MenuContent actor={actor} waiting={waiting} />
          </nav>
        </details>
      </header>
      <main id="content" className="mx-auto w-full max-w-6xl px-5 py-8 sm:px-8 sm:py-10">
        {children}
      </main>
    </div>
  );
}

export function PageTitle({ children, intro, action }: { children: ReactNode; intro?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-4xl">{children}</h1>
        {intro && <p className="mt-2 max-w-2xl text-lg text-soft">{intro}</p>}
      </div>
      {action}
    </div>
  );
}
