import type { Metadata } from 'next';
import { Link } from '@/ui/link';
import { isActive, listOwnTrips, type BookingView } from '@/modules/bookings';
import { listOwnQuotations } from '@/modules/quotations';
import { today } from '@/platform/clock';
import { plural, showDates } from '@/platform/words';
import { ButtonLink } from '@/ui/button';
import { Empty, LineLink, Lines, Panel } from '@/ui/panel';
import { Scene } from '@/ui/scene';
import { Status } from '@/ui/status';
import { bookingStates, quotationStates } from '../_lib/labels';
import { requirePageFor } from '../_lib/session';
import { PageTitle, SignedInFrame } from '../_parts/signed-in-frame';

export const metadata: Metadata = { title: 'My trips' };

export default async function MyTripsPage() {
  const actor = await requirePageFor('trips.own');
  const [trips, quotations] = await Promise.all([listOwnTrips(actor), listOwnQuotations(actor)]);
  // An accepted price lives on as a trip.
  const asked = quotations.filter(({ state }) => state !== 'accepted').slice(0, 10);
  const coming = trips.filter((trip) => isActive(trip) && trip.endsOn >= today());
  const other = trips.filter((trip) => !coming.includes(trip)).reverse();
  return (
    <SignedInFrame actor={actor}>
      <PageTitle
        action={
          <ButtonLink href="/trips" look={coming.length > 0 ? 'quiet' : 'main'}>
            Find a trip
          </ButtonLink>
        }
      >
        My trips
      </PageTitle>
      {coming.length === 0 ? (
        <Panel>
          <Empty title="No trips planned">Pick one, and everything about it shows up here.</Empty>
        </Panel>
      ) : (
        <TripCards trips={coming} />
      )}
      {asked.length > 0 && (
        <section className="mt-14 max-w-3xl">
          <Panel title="Prices you asked for">
            <Lines>
              {asked.map((quotation) => (
                <LineLink key={quotation.id} href={`/my-trips/quotations/${quotation.id}`}>
                  <span className="flex flex-wrap items-center justify-between gap-3">
                    <span>
                      <span className="block font-semibold">{quotation.service.name}</span>
                      <span className="block text-[0.9375rem] text-soft">
                        {showDates(quotation.startsOn, quotation.endsOn)}, {plural(quotation.people, 'person', 'people')}
                      </span>
                    </span>
                    <Status tone={quotationStates[quotation.state].tone}>{quotationStates[quotation.state].label}</Status>
                  </span>
                </LineLink>
              ))}
            </Lines>
          </Panel>
        </section>
      )}
      {other.length > 0 && (
        <section className="mt-14">
          <h2 className="mb-5 text-2xl">Before</h2>
          <TripCards trips={other} />
        </section>
      )}
    </SignedInFrame>
  );
}

function TripCards({ trips }: { trips: BookingView[] }) {
  return (
    <ul className="grid gap-x-6 gap-y-8 sm:grid-cols-2">
      {trips.map((trip) => (
        <li key={trip.id}>
          <Link href={`/my-trips/${trip.id}`} className="block rounded-panel">
            <Scene name={trip.service.scene} sizes="(min-width: 640px) 46vw, 92vw" className={`h-44 w-full rounded-panel ${trip.status === 'cancelled' ? 'grayscale' : ''}`} />
            <span className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xl font-semibold tracking-tight">{trip.service.name}</span>
              <Status tone={bookingStates[trip.status].tone}>{bookingStates[trip.status].label}</Status>
            </span>
            <span className="mt-0.5 block text-soft">
              {showDates(trip.startsOn, trip.endsOn)}, {plural(trip.people, 'person', 'people')}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
