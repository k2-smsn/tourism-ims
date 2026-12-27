import type { ReactNode } from 'react';
import { Brand } from './public-frame';

// A page that asks for one thing.
export function StepFrame({ title, intro, notice, children, after }: { title: string; intro?: ReactNode; notice?: string; children?: ReactNode; after?: ReactNode }) {
  return (
    <div className="grid min-h-dvh grid-rows-[auto_1fr] px-5">
      <header className="mx-auto flex h-16 w-full max-w-6xl items-center">
        <Brand />
      </header>
      <main id="content" className="mx-auto w-full max-w-md py-10 sm:py-16">
        <h1 className="text-4xl">{title}</h1>
        {intro && <p className="mt-3 text-lg text-soft">{intro}</p>}
        {notice && (
          <p role="status" className="mt-6 rounded-control bg-good-soft px-4 py-3 text-good">
            {notice}
          </p>
        )}
        {children && <div className="mt-8">{children}</div>}
        {after && <div className="mt-8 grid gap-2 text-soft">{after}</div>}
      </main>
    </div>
  );
}

export const linkLook = 'font-semibold text-ink underline decoration-accent decoration-2 underline-offset-4 hover:decoration-ink';
