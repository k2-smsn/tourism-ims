import Link from 'next/link';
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
        <div className="mx-auto grid max-w-6xl gap-8 px-5 py-12 text-soft sm:grid-cols-3">
          <div>
            <p className="font-semibold text-ink">Islaya Travel</p>
            <p>12 Amihan Street, Bayview, Example City</p>
          </div>
          <div>
            <p className="font-semibold text-ink">Talk to us</p>
            <p>0900 000 0000</p>
            <p>hello@islaya.example</p>
          </div>
          <div>
            <p className="font-semibold text-ink">Office hours</p>
            <p>Monday to Saturday, 9:00 AM to 5:00 PM</p>
            <p className="mt-3 text-sm">Islaya is a made-up agency. No real trips are sold here.</p>
          </div>
        </div>
      </footer>
    </>
  );
}
