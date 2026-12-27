import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { findPublishedService } from '@/modules/catalog';
import { bookableDepartures } from '@/modules/departures';
import { showMoney } from '@/platform/money';
import { plural, showDates } from '@/platform/words';
import { ButtonLink } from '@/ui/button';
import { Empty, Facts, Line, Lines, Panel } from '@/ui/panel';
import { Scene } from '@/ui/scene';
import { documentNames, kindNames } from '../../_lib/labels';
import { PublicFrame } from '../../_parts/public-frame';

async function find(id: string) {
  return /^[1-9]\d{0,14}$/.test(id) ? findPublishedService(id) : null;
}

export async function generateMetadata({ params }: PageProps<'/trips/[id]'>): Promise<Metadata> {
  return { title: (await find((await params).id))?.name ?? 'Trip not found' };
}

export default async function TripPage({ params }: PageProps<'/trips/[id]'>) {
  const service = await find((await params).id);
  if (!service) notFound();
  const departures = service.kind === 'scheduled' ? await bookableDepartures(service.id) : [];
  return (
    <PublicFrame>
      <article className="mx-auto max-w-6xl px-5 py-8">
        <Scene name={service.scene} className="h-56 w-full rounded-panel sm:h-80" />
        <div className="mt-10 grid items-start gap-12 lg:grid-cols-[1.3fr_1fr]">
          <div>
            <p className="text-lg text-soft">{service.place}</p>
            <h1 className="mt-1 text-5xl">{service.name}</h1>
            <p className="mt-6 max-w-2xl whitespace-pre-line text-lg">{service.description}</p>
          </div>
          <div className="grid gap-8">
            {(service.kind !== 'scheduled' || departures.some((departure) => departure.seatsTaken < departure.seats)) && (
              <ButtonLink href={`/trips/${service.id}/book`} prefetch={false}>
                {service.price === null ? 'Ask for a price' : 'Book this trip'}
              </ButtonLink>
            )}
            <Panel>
              <Facts
                facts={[
                  { label: 'Price for one person', value: service.price === null ? 'On request' : showMoney(service.price) },
                  { label: 'Length', value: plural(service.days, 'day') },
                  { label: 'Dates', value: kindNames[service.kind] },
                  { label: 'Down payment', value: `${service.downPaymentPercent}%` },
                  { label: 'Bring', value: service.documents.map((document) => documentNames[document]).join(', ') || 'No documents needed' },
                ]}
              />
            </Panel>
            {service.kind === 'scheduled' && (
              <Panel title="Departures">
                {departures.length === 0 ? (
                  <Empty title="No dates yet">Ask the office about the next one.</Empty>
                ) : (
                  <Lines>
                    {departures.map((departure) => {
                      const left = departure.seats - departure.seatsTaken;
                      return (
                        <Line key={departure.id} className="justify-between">
                          <span className="font-semibold">{showDates(departure.startsOn, departure.endsOn)}</span>
                          <span className="text-soft">{left === 0 ? 'Full' : `${plural(left, 'seat')} left`}</span>
                        </Line>
                      );
                    })}
                  </Lines>
                )}
              </Panel>
            )}
          </div>
        </div>
      </article>
    </PublicFrame>
  );
}
