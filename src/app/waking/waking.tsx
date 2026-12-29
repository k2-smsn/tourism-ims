'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/ui/button';

const TRIES = 3;

// Asks until the system is ready, and then opens the page that the person wanted.
export function Waking() {
  const [late, setLate] = useState(false);

  useEffect(() => {
    let gone = false;
    const ask = async () => {
      for (let tries = 0; tries < TRIES && !gone; tries += 1) {
        // With the link of an email, because somebody without a session is let in by it.
        const answer = await fetch(`/ready${window.location.search}`, { cache: 'no-store' }).catch(() => null);
        if (gone) return;
        if (answer?.ok) return window.location.reload();
        await new Promise((done) => setTimeout(done, 1000));
      }
      if (!gone) setLate(true);
    };
    void ask();
    return () => {
      gone = true;
    };
  }, []);

  if (late) {
    return (
      <div className="grid justify-items-start gap-4">
        <p role="alert" className="text-lg text-soft">
          This takes longer than it should. Please try again, or contact the office.
        </p>
        <Button onClick={() => window.location.reload()}>Try again</Button>
      </div>
    );
  }
  return (
    <div role="status" className="grid gap-8 text-soft">
      <p className="text-lg">It was quiet here for a while. Your page opens by itself in about half a minute.</p>
      <p className="flex items-center gap-3">
        <span aria-hidden className="size-5 animate-spin rounded-full border-2 border-current border-r-transparent" />
        Please wait
      </p>
    </div>
  );
}
