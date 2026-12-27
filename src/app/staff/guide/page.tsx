import type { Metadata } from 'next';
import { listOwnDepartures } from '@/modules/departures';
import { Empty, Facts, Panel } from '@/ui/panel';
import { requirePageFor } from '../../_lib/session';
import { showDates } from '../../_lib/words';
import { GroupMessages, LeadButtons } from '../../_parts/departure-parts';
import { PageTitle, SignedInFrame } from '../../_parts/signed-in-frame';

export const metadata: Metadata = { title: 'My departures' };

export default async function GuidePage() {
  const actor = await requirePageFor('departures.guide');
  const departures = await listOwnDepartures(actor);
  return (
    <SignedInFrame actor={actor}>
      <PageTitle>My departures</PageTitle>
      {departures.length === 0 && (
        <Panel>
          <Empty title="No tours yet">The manager gives you a tour, and it shows up here.</Empty>
        </Panel>
      )}
      <div className="grid gap-14">
        {departures.map((departure) => (
          <section key={departure.id} className="grid max-w-3xl gap-5">
            <h2 className="px-1 text-3xl">{departure.service.name}</h2>
            <Panel>
              <Facts
                facts={[
                  { label: 'Dates', value: showDates(departure.startsOn, departure.endsOn) },
                  { label: 'Place', value: departure.service.place },
                  { label: 'People', value: departure.seatsTaken },
                ]}
              />
            </Panel>
            <div className="flex flex-wrap gap-3">
              <LeadButtons departure={departure} />
            </div>
            <GroupMessages messages={departure.messages} />
          </section>
        ))}
      </div>
    </SignedInFrame>
  );
}
