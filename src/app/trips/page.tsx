import type { Metadata } from 'next';
import { connection } from 'next/server';
import Link from 'next/link';
import { listPublishedServices } from '@/modules/catalog';
import { showMoney } from '@/platform/money';
import { plural } from '@/platform/words';
import { Empty } from '@/ui/panel';
import { Scene } from '@/ui/scene';
import { kindNames } from '../_lib/labels';
import { PublicFrame } from '../_parts/public-frame';

export const metadata: Metadata = { title: 'Trips' };

export default async function TripsPage() {
  await connection();
  const services = await listPublishedServices();
  return (
    <PublicFrame>
      <div className="mx-auto max-w-6xl px-5 py-12">
        <h1 className="text-5xl sm:text-6xl">Where to?</h1>
        {services.length === 0 ? (
          <Empty title="No trips yet">New ones are being prepared. Come back soon.</Empty>
        ) : (
          <ul className="mt-10 grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
            {services.map((service) => (
              <li key={service.id}>
                <Link href={`/trips/${service.id}`} className="group block rounded-panel">
                  <Scene name={service.scene} className="aspect-[8/5] w-full rounded-panel transition-transform duration-300 group-hover:scale-[1.015]" />
                  <h2 className="mt-4 text-xl">{service.name}</h2>
                  <p className="mt-1 text-soft">{service.summary}</p>
                  <p className="mt-2 text-[0.9375rem] font-semibold">
                    {service.price === null ? kindNames.on_request : `${showMoney(service.price)} each`}, {plural(service.days, 'day')}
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
