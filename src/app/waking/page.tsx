import type { Metadata } from 'next';
import { connection } from 'next/server';
import { StepFrame } from '../_parts/step-frame';
import { Waking } from './waking';

export const metadata: Metadata = { title: 'Getting things ready', robots: { index: false } };

// Shown in the place of a page that needs the database while it still sleeps. The address stays the one of that page.
export default async function WakingPage() {
  await connection();
  return (
    <StepFrame title="Getting things ready">
      <Waking />
      {/* A browser without scripts opens the same address again after a few seconds. */}
      <noscript>
        <meta httpEquiv="refresh" content="8" />
      </noscript>
    </StepFrame>
  );
}
