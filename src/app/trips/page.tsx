import type { Metadata } from 'next';
import { connection } from 'next/server';
import { Link } from '@/ui/link';
import { readShowcase } from '@/modules/showcase';
import { showMoney } from '@/platform/money';
import { plural } from '@/platform/words';
import { Empty } from '@/ui/panel';
import { Scene } from '@/ui/scene';
import { kindNames } from '../_lib/labels';
import { PublicFrame } from '../_parts/public-frame';

export const metadata: Metadata = { title: 'Trips' };

export default async function TripsPage() {
  await connection();
  const { trips } = await readShowcase();
  return (
    <PublicFrame>
      <div className="mx-auto max-w-6xl px-5 py-12">
        <h1 className="text-5xl sm:text-6xl">Where to?</h1>
        {trips.length === 0 ? (
          <Empty title="No trips yet">New ones are being prepared. Come back soon.</Empty>
        ) : (
          <ul className="mt-10 grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
            {trips.map((trip, index) => (
              <li key={trip.id}>
                <Link href={`/trips/${trip.id}`} className="group block rounded-panel">
                  <Scene name={trip.scene} sizes="(min-width: 1024px) 352px, (min-width: 640px) 46vw, 92vw" first={index < 3} className="aspect-[8/5] w-full rounded-panel transition-transform duration-300 group-hover:scale-[1.015]" />
                  <h2 className="mt-4 text-xl">{trip.name}</h2>
                  <p className="mt-1 text-soft">{trip.summary}</p>
                  <p className="mt-2 text-[0.9375rem] font-semibold">
                    {trip.price === null ? kindNames.on_request : `${showMoney(trip.price)} each`}, {plural(trip.days, 'day')}
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </PublicFrame>
  );
}
