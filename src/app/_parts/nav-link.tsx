'use client';

import { Link } from '@/ui/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { classes } from '@/ui/classes';

export function NavLink({ href, children }: { href: string; children: ReactNode }) {
  const path = usePathname();
  const current = path === href || path.startsWith(`${href}/`);
  return (
    <Link
      href={href}
      aria-current={current ? 'page' : undefined}
      className={classes('flex min-h-11 items-center gap-3 rounded-control px-3 py-2 font-semibold lg:min-h-8 lg:py-1 transition-colors', current ? 'bg-accent text-on-accent [&_.text-soft]:text-on-accent' : 'hover:bg-sunken')}
    >
      {children}
    </Link>
  );
}
