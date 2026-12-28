import { Link } from '@/ui/link';
import type { ReactNode } from 'react';
import { ButtonLink } from '@/ui/button';
import { Logo } from '@/ui/logo';

export function Brand({ href = '/' }: { href?: string }) {
  return (
    <Link href={href} className="flex items-center gap-2.5 text-xl font-bold tracking-tight">
      <Logo />
      Islaya
    </Link>
  );
}

export function PublicFrame({ children }: { children: ReactNode }) {
  return (
    <>
      <header className="sticky top-0 z-20 bg-page/85 backdrop-blur-lg">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-5">
          <Brand />
          <nav aria-label="Main" className="flex items-center gap-2">
            <Link href="/trips" className="rounded-full px-4 py-2 font-semibold hover:bg-sunken">
              Trips
            </Link>
            <Link href="/sign-in" className="rounded-full px-4 py-2 font-semibold hover:bg-sunken">
              Sign in
            </Link>
            <ButtonLink href="/sign-up" size="small" className="max-sm:hidden">
              Create an account
            </ButtonLink>
          </nav>
        </div>
      </header>
      <main id="content">{children}</main>
      <footer className="mt-24 border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-10 gap-y-4 px-5 py-10 text-soft">
          <p>Islaya is a made-up agency. No real trips are sold here.</p>
          <Link href="/contact" className="font-semibold text-ink underline decoration-accent decoration-2 underline-offset-4">
            Contact the office
          </Link>
        </div>
      </footer>
    </>
  );
}
