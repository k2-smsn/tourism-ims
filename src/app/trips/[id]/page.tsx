import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { findShownTrip } from '@/modules/showcase';
import { showMoney } from '@/platform/money';
import { plural, showDates } from '@/platform/words';
import { ButtonLink } from '@/ui/button';
import { Empty, Facts, Line, Lines, Panel } from '@/ui/panel';
import { Scene } from '@/ui/scene';
import { documentNames, kindNames } from '../../_lib/labels';
import { PublicFrame } from '../../_parts/public-frame';

export async function generateMetadata({ params }: PageProps<'/trips/[id]'>): Promise<Metadata> {
  return { title: (await findShownTrip((await params).id))?.name ?? 'Trip not found' };
}

export default async function TripPage({ params }: PageProps<'/trips/[id]'>) {
  const trip = await findShownTrip((await params).id);
  if (!trip) notFound();
  const { departures } = trip;
  return (
    <PublicFrame>
      <article className="mx-auto max-w-6xl px-5 py-8">
        <Scene name={trip.scene} sizes="(min-width: 1152px) 1112px, 94vw" first className="h-56 w-full rounded-panel sm:h-80" />
        <div className="mt-10 grid items-start gap-12 lg:grid-cols-[1.3fr_1fr]">
          <div>
            <p className="text-lg text-soft">{trip.place}</p>
            <h1 className="mt-1 text-5xl">{trip.name}</h1>
            <p className="mt-6 max-w-2xl whitespace-pre-line text-lg">{trip.description}</p>
          </div>
          <div className="grid gap-8">
            {(trip.kind !== 'scheduled' || departures.some((departure) => departure.seatsTaken < departure.seats)) && (
              <ButtonLink href={`/trips/${trip.id}/book`} prefetch={false}>
                {trip.price === null ? 'Ask for a price' : 'Book this trip'}
              </ButtonLink>
            )}
            <Panel>
              <Facts
                facts={[
                  { label: 'Price for one person', value: trip.price === null ? 'On request' : showMoney(trip.price) },
                  { label: 'Length', value: plural(trip.days, 'day') },
                  { label: 'Dates', value: kindNames[trip.kind] },
                  { label: 'Down payment', value: `${trip.downPaymentPercent}%` },
                  { label: 'Bring', value: trip.documents.map((document) => documentNames[document]).join(', ') || 'No documents needed' },
                ]}
              />
            </Panel>
            {trip.kind === 'scheduled' && (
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
