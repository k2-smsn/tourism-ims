import { ArrowLeft } from 'lucide-react';
import { Link } from '@/ui/link';
import type { ReactNode } from 'react';
import { classes } from '@/ui/classes';

// A list with the chosen record beside it. On a small screen the record takes the place of the list.
export function SplitView({ list, detail, back, empty }: { list: ReactNode; detail: ReactNode | null; back: string; empty: string }) {
  return (
    <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className={classes('min-w-0 gap-4', detail ? 'hidden lg:grid' : 'grid')}>{list}</div>
      <div className="min-w-0 lg:sticky lg:top-10">
        {detail ? (
          <>
            <Link href={back} className="mb-4 inline-flex items-center gap-2 rounded-full py-2 pr-4 font-semibold lg:hidden">
              <ArrowLeft aria-hidden size={18} /> Back to the list
            </Link>
            {detail}
          </>
        ) : (
          <p className="hidden rounded-panel border border-dashed border-line px-6 py-16 text-center text-soft lg:block">{empty}</p>
        )}
      </div>
    </div>
  );
}
