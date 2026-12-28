import { ChevronRight } from 'lucide-react';
import { Link } from './link';
import type { ReactNode } from 'react';
import { classes } from './classes';

export function Panel({ title, note, action, children, className }: { title?: string; note?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={classes('grid content-start gap-3', className)}>
      {(title || action) && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-1">
          {title && <h2 className="text-xl">{title}</h2>}
          {action}
        </div>
      )}
      <div className="overflow-hidden rounded-panel bg-surface">{children}</div>
      {note && <p className="px-1 text-[0.9375rem] text-soft">{note}</p>}
    </section>
  );
}

export function PanelBody({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={classes('p-5 sm:p-6', className)}>{children}</div>;
}

// Lines of a panel, with a hairline between them.
export function Lines({ children }: { children: ReactNode }) {
  return <ul className="divide-y divide-line">{children}</ul>;
}

export function Line({ children, className }: { children: ReactNode; className?: string }) {
  return <li className={classes('flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5', className)}>{children}</li>;
}

export function LineLink({ href, current = false, children }: { href: string; current?: boolean; children: ReactNode }) {
  return (
    <li>
      <Link
        href={href}
        aria-current={current ? 'true' : undefined}
        className={classes('flex min-h-14 items-center gap-4 px-5 py-3 transition-colors hover:bg-sunken focus-visible:-outline-offset-3', current && 'bg-sunken')}
      >
        <span className="min-w-0 flex-1">{children}</span>
        <ChevronRight aria-hidden size={18} className="shrink-0 text-soft" />
      </Link>
    </li>
  );
}

export interface Fact {
  label: string;
  value: ReactNode;
}

export function Facts({ facts }: { facts: Fact[] }) {
  return (
    <dl className="divide-y divide-line">
      {facts.map(({ label, value }) => (
        <div key={label} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-0.5 px-5 py-3.5">
          <dt className="text-soft">{label}</dt>
          <dd className="min-w-0 break-words font-medium">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="grid justify-items-center gap-2 px-6 py-12 text-center">
      <p className="text-lg font-semibold">{title}</p>
      {children && <div className="max-w-md text-soft">{children}</div>}
    </div>
  );
}
