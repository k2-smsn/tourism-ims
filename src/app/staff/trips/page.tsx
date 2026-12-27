import type { Metadata } from 'next';
import { listComingTrips, type ComingTrip } from '@/modules/readiness';
import { daysBetween, today } from '@/platform/clock';
import { plural, showDates } from '@/platform/words';
import { Empty, LineLink, Lines, Panel } from '@/ui/panel';
import { Status } from '@/ui/status';
import { checkNames, readinessStates } from '../../_lib/labels';
import { pageNumber, valueOf } from '../../_lib/query';
import { requirePageFor } from '../../_lib/session';
import { Choices, Pages } from '../../_parts/filters';
import { ReadinessRing } from '../../_parts/readiness-parts';
import { PageTitle, SignedInFrame } from '../../_parts/signed-in-frame';

export const metadata: Metadata = { title: 'Coming trips' };

const path = '/staff/trips';

export default async function TripsPage({ searchParams }: PageProps<'/staff/trips'>) {
  const actor = await requirePageFor('bookings.view');
  const query = await searchParams;
  const { trips, counts, page, pages } = await listComingTrips(actor, { state: valueOf(query, 'state'), page: pageNumber(query) });
  const intro = counts.at_risk > 0 ? `${plural(counts.at_risk, 'trip')} at risk. Start there.` : 'No trip is at risk.';
  return (
    <SignedInFrame actor={actor}>
      <PageTitle intro={intro}>Coming trips</PageTitle>
      <div className="grid max-w-4xl gap-4">
        <Choices
          path={path}
          query={query}
          name="state"
          label="Readiness"
          options={[
            { value: '', label: 'All' },
            { value: 'at_risk', label: `At risk ${counts.at_risk}` },
            { value: 'needs_work', label: `Needs work ${counts.needs_work}` },
            { value: 'ready', label: `Ready ${counts.ready}` },
          ]}
        />
        <Panel>
          {trips.length === 0 ? (
            <Empty title="No trips here" />
          ) : (
            <Lines>
              {trips.map((trip) => (
                <TripLine key={trip.id} trip={trip} />
              ))}
            </Lines>
          )}
        </Panel>
        <Pages path={path} query={query} page={page} pages={pages} />
      </div>
    </SignedInFrame>
  );
}

function whenOf({ startsOn }: ComingTrip): string {
  const days = daysBetween(today(), startsOn);
  if (days < 0) return 'On the road';
  return days === 0 ? 'Leaves today' : `Leaves in ${plural(days, 'day')}`;
}

function TripLine({ trip }: { trip: ComingTrip }) {
  const { state, checks } = trip.readiness;
  // A late check matters more than the next one.
  const next = checks.find((check) => check.late) ?? checks.find((check) => !check.done);
  return (
    <LineLink href={`/staff/bookings?id=${trip.id}`}>
      <span className="flex items-center gap-4">
        <span className="shrink-0">
          <ReadinessRing readiness={trip.readiness} size="small" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold sm:truncate">
            {trip.service.name}, {trip.customer.name}
          </span>
          <span className="block text-[0.9375rem] text-soft sm:truncate">
            {whenOf(trip)}. {next ? `${checkNames[next.name]}: ${next.text}` : showDates(trip.startsOn, trip.endsOn)}
          </span>
        </span>
        <span className="hidden sm:block">
          <Status tone={readinessStates[state].tone}>{readinessStates[state].label}</Status>
        </span>
      </span>
    </LineLink>
  );
}
