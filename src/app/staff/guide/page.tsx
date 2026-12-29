import type { Metadata } from 'next';
import type { Actor } from '@/modules/access';
import { listOwnDepartures } from '@/modules/departures';
import { listGroup } from '@/modules/travelers';
import { showDates } from '@/platform/words';
import { Empty, Facts, Lines, Panel } from '@/ui/panel';
import { requirePageFor } from '../../_lib/session';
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
            <GroupPanel actor={actor} departureId={departure.id} />
            <GroupMessages messages={departure.messages} />
          </section>
        ))}
      </div>
    </SignedInFrame>
  );
}

async function GroupPanel({ actor, departureId }: { actor: Actor; departureId: number }) {
  const group = await listGroup(actor, departureId);
  return (
    <Panel title="The group" note="Only confirmed trips are listed.">
      {group.length === 0 ? (
        <Empty title="Nobody is listed yet" />
      ) : (
        <Lines>
          {group.map(({ id, name, needs, emergencyContact, customer }) => (
            <li key={id} className="px-5 py-3.5">
              <p className="font-semibold">{name}</p>
              {needs && <p className="whitespace-pre-line">{needs}</p>}
              <p className="text-[0.9375rem] text-soft">
                Booked by {customer}.{emergencyContact && ` In an emergency: ${emergencyContact}`}
              </p>
            </li>
          ))}
        </Lines>
      )}
    </Panel>
  );
}
