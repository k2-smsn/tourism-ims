import type { Metadata } from 'next';
import type { Actor } from '@/modules/access';
import { listServices } from '@/modules/catalog';
import { findDeparture, listDepartures, listGuides, type DepartureView, type GroupMessage } from '@/modules/departures';
import { addDays, today } from '@/platform/clock';
import { showDate, showDates } from '@/platform/words';
import { Field, SelectField, TextArea } from '@/ui/field';
import { Empty, Facts, LineLink, Lines, Panel } from '@/ui/panel';
import { Sheet } from '@/ui/sheet';
import { Status } from '@/ui/status';
import { departureStates } from '../../_lib/labels';
import { idOf, valueOf, withQuery } from '../../_lib/query';
import { requirePageFor } from '../../_lib/session';
import { GroupMessages, LeadButtons } from '../../_parts/departure-parts';
import { Choices } from '../../_parts/filters';
import { PageTitle, SignedInFrame } from '../../_parts/signed-in-frame';
import { SplitView } from '../../_parts/split-view';
import { addDepartureAction, assignGuideAction, cancelDepartureAction, changeSeatsAction, openDepartureAction } from './actions';

export const metadata: Metadata = { title: 'Departures' };

const path = '/staff/departures';

export default async function DeparturesPage({ searchParams }: PageProps<'/staff/departures'>) {
  const actor = await requirePageFor('departures.view');
  const query = await searchParams;
  const departures = await listDepartures(actor, { when: valueOf(query, 'when') });
  const id = idOf(query);
  const chosen = id ? await findDeparture(actor, id) : null;
  // A new departure starts with the choice of a tour, so it needs both.
  const adds = actor.permissions.has('departures.manage') && actor.permissions.has('catalog.view');
  const tours = adds ? (await listServices(actor)).filter(({ kind }) => kind === 'scheduled') : [];
  return (
    <SignedInFrame actor={actor}>
      <PageTitle
        action={
          adds && (
            <Sheet open="Add a departure" title="Add a departure" action={addDepartureAction} submit="Add departure">
              <SelectField name="serviceId" label="Tour" options={tours.map((tour) => ({ value: String(tour.id), label: tour.name }))} choose="Choose a tour" required />
              <Field name="startsOn" label="First day" type="date" min={addDays(today(), 1)} max={addDays(today(), 730)} required />
              <Field name="seats" label="Seats" inputMode="numeric" required />
            </Sheet>
          )
        }
      >
        Departures
      </PageTitle>
      <SplitView
        back={withQuery(path, query, { id: '' })}
        empty="Choose a departure to see its seats and guide."
        detail={chosen && <DepartureDetail actor={actor} {...chosen} />}
        list={
          <>
            <Choices path={path} query={query} name="when" label="When" options={[{ value: '', label: 'Coming' }, { value: 'past', label: 'Past' }]} />
            <Panel>
              {departures.length === 0 ? (
                <Empty title="No departures" />
              ) : (
                <Lines>
                  {departures.map((departure) => (
                    <LineLink key={departure.id} href={withQuery(path, query, { id: String(departure.id) })} current={departure.id === chosen?.departure.id}>
                      <span className="flex items-center justify-between gap-3">
                        <span className="min-w-0">
                          <span className="block truncate font-semibold">{departure.service.name}</span>
                          <span className="block text-[0.9375rem] text-soft">
                            {showDate(departure.startsOn)}, {departure.guide ?? 'no guide yet'}
                          </span>
                        </span>
                        <span className="whitespace-nowrap text-[0.9375rem]">
                          {departure.status === 'cancelled' ? 'Cancelled' : `${departure.seatsTaken} of ${departure.seats}`}
                        </span>
                      </span>
                    </LineLink>
                  ))}
                </Lines>
              )}
            </Panel>
          </>
        }
      />
    </SignedInFrame>
  );
}

async function DepartureDetail({ actor, departure, messages }: { actor: Actor; departure: DepartureView; messages: GroupMessage[] }) {
  const { tone, label } = departureStates[departure.status];
  const planned = departure.status === 'open' || departure.status === 'closed';
  const manages = planned && actor.permissions.has('departures.manage');
  const guides = manages ? await listGuides(actor) : [];
  const hidden = <input type="hidden" name="departureId" value={departure.id} />;
  return (
    <div className="grid gap-6" key={departure.id}>
      <div className="flex flex-wrap items-center gap-3 px-1">
        <h2 className="text-2xl">{departure.service.name}</h2>
        <Status tone={tone}>{label}</Status>
      </div>
      <Panel>
        <Facts
          facts={[
            { label: 'Dates', value: showDates(departure.startsOn, departure.endsOn) },
            { label: 'Seats taken', value: `${departure.seatsTaken} of ${departure.seats}` },
            { label: 'Guide', value: departure.guide ?? 'Nobody yet' },
            ...(departure.cancelReason ? [{ label: 'Cancelled because', value: departure.cancelReason }] : []),
          ]}
        />
      </Panel>
      {manages && (
        <div className="flex flex-wrap gap-3">
          <Sheet key={departure.guideId} open={departure.guideId ? 'Change guide' : 'Assign a guide'} look="quiet" size="small" title="Who guides this tour?" action={assignGuideAction} submit="Save guide">
            {hidden}
            <SelectField
              name="guideId"
              label="Guide"
              choose="Nobody"
              options={guides.map((guide) => ({ value: String(guide.accountId), label: guide.name }))}
              defaultValue={String(departure.guideId ?? '')}
              hint="Somebody on leave or on another tour that day is refused."
            />
          </Sheet>
          <Sheet key={`seats ${departure.seats}`} open="Change seats" look="quiet" size="small" title="Change the number of seats" action={changeSeatsAction} submit="Save seats">
            {hidden}
            <Field name="seats" label="Seats" inputMode="numeric" defaultValue={departure.seats} hint={`${departure.seatsTaken} are taken.`} required />
          </Sheet>
          {departure.startsOn > today() && (
            <Sheet
              key={departure.status}
              open={departure.status === 'open' ? 'Stop booking' : 'Open booking'}
              look="quiet"
              size="small"
              title={departure.status === 'open' ? 'Stop taking bookings?' : 'Take bookings again?'}
              intro="Bookings that exist are not touched."
              action={openDepartureAction}
              submit={departure.status === 'open' ? 'Stop booking' : 'Open booking'}
            >
              {hidden}
              <input type="hidden" name="open" value={departure.status === 'open' ? 'no' : 'yes'} />
            </Sheet>
          )}
          {!departure.guideId && <LeadButtons departure={departure} />}
          {departure.endsOn >= today() && (
            <Sheet open="Cancel departure" look="danger" size="small" danger title="Cancel this departure?" intro="Every booking on it is cancelled and refunded in full. This cannot be undone." action={cancelDepartureAction} submit="Cancel the departure">
              {hidden}
              <TextArea name="reason" label="Reason, as customers read it" required maxLength={300} rows={3} />
            </Sheet>
          )}
        </div>
      )}
      <GroupMessages messages={messages} />
    </div>
  );
}
