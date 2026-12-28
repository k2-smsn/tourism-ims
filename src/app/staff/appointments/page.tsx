import type { Metadata } from 'next';
import { Link } from '@/ui/link';
import type { Actor } from '@/modules/access';
import { findAppointment, listAppointments, type AppointmentView } from '@/modules/appointments';
import { today } from '@/platform/clock';
import { plural, showDate, showHour } from '@/platform/words';
import { TextArea } from '@/ui/field';
import { Empty, Facts, LineLink, Lines, Panel, PanelBody } from '@/ui/panel';
import { Sheet } from '@/ui/sheet';
import { Status } from '@/ui/status';
import { appointmentStates } from '../../_lib/labels';
import { idOf, pageNumber, valueOf, withQuery } from '../../_lib/query';
import { requirePageFor } from '../../_lib/session';
import { Choices, Pages } from '../../_parts/filters';
import { PageTitle, SignedInFrame } from '../../_parts/signed-in-frame';
import { SplitView } from '../../_parts/split-view';
import { linkLook } from '../../_parts/step-frame';
import { VisitFields } from '../../_parts/visit-fields';
import { cancelAppointmentAction, completeAppointmentAction, confirmAppointmentAction, moveAppointmentAction } from './actions';

export const metadata: Metadata = { title: 'Appointments' };

const path = '/staff/appointments';

export default async function StaffAppointmentsPage({ searchParams }: PageProps<'/staff/appointments'>) {
  const actor = await requirePageFor('appointments.view');
  const query = await searchParams;
  const { appointments, total, page, pages } = await listAppointments(actor, { show: valueOf(query, 'show'), page: pageNumber(query) });
  const id = idOf(query);
  const chosen = id ? await findAppointment(actor, id) : null;
  const receives = actor.permissions.has('appointments.manage');
  return (
    <SignedInFrame actor={actor}>
      <PageTitle intro={receives ? 'Whoever confirms a visit receives the customer.' : undefined}>Appointments</PageTitle>
      <SplitView
        back={withQuery(path, query, { id: '' })}
        empty="Choose a visit to see what it is about."
        detail={chosen && <VisitDetail visit={chosen} actor={actor} />}
        list={
          <>
            <Choices
              path={path}
              query={query}
              name="show"
              label="Appointments to show"
              options={[
                { value: '', label: 'Coming' },
                { value: 'pending', label: 'To confirm' },
                ...(receives ? [{ value: 'mine', label: 'Mine' }] : []),
                { value: 'past', label: 'Past' },
              ]}
            />
            <Panel note={plural(total, 'appointment')}>
              {appointments.length === 0 ? (
                <Empty title="No appointments here" />
              ) : (
                <Lines>
                  {appointments.map((visit) => (
                    <LineLink key={visit.id} href={withQuery(path, query, { id: String(visit.id) })} current={visit.id === chosen?.id}>
                      <span className="flex items-center justify-between gap-3">
                        <span className="min-w-0">
                          <span className="block truncate font-semibold">
                            {showDate(visit.day)}, {showHour(visit.hour)}
                          </span>
                          <span className="block truncate text-[0.9375rem] text-soft">
                            {visit.customer.name}
                            {visit.staff && `, with ${visit.staff}`}
                          </span>
                        </span>
                        <Status tone={appointmentStates[visit.status].tone}>{appointmentStates[visit.status].label}</Status>
                      </span>
                    </LineLink>
                  ))}
                </Lines>
              )}
            </Panel>
            <Pages path={path} query={query} page={page} pages={pages} />
          </>
        }
      />
    </SignedInFrame>
  );
}

function VisitDetail({ visit, actor }: { visit: AppointmentView; actor: Actor }) {
  const { status, customer, day, hour } = visit;
  const mine = visit.staffId === actor.accountId;
  const active = actor.permissions.has('appointments.manage') && (status === 'pending' || status === 'confirmed');
  const hidden = <input type="hidden" name="appointmentId" value={visit.id} />;
  return (
    <div className="grid gap-6" key={`${visit.id} ${status} ${visit.staffId} ${day} ${hour}`}>
      <div className="px-1">
        <Status tone={appointmentStates[status].tone}>{appointmentStates[status].label}</Status>
        <h2 className="mt-2 text-2xl">
          {showDate(day)}, {showHour(hour)}
        </h2>
      </div>
      {active && (
        <div className="flex flex-wrap gap-3">
          {!mine && day >= today() && (
            <Sheet
              open={visit.staff ? 'Take over' : 'Confirm'}
              size="small"
              title={visit.staff ? `Take over from ${visit.staff}?` : 'Confirm this visit?'}
              intro={`You receive ${customer.name} at the office.`}
              action={confirmAppointmentAction}
              submit={visit.staff ? 'Take over' : 'Confirm'}
            >
              {hidden}
            </Sheet>
          )}
          {mine && day <= today() && (
            <Sheet open="Finish" size="small" title="Did the visit take place?" action={completeAppointmentAction} submit="Yes, finish it">
              {hidden}
            </Sheet>
          )}
          <Sheet open="Move" look="quiet" size="small" title="Move this visit" intro="You receive the customer at the new time. Agree on it with them first." action={moveAppointmentAction} submit="Move visit">
            {hidden}
            <VisitFields day={day > today() ? day : undefined} hour={hour} />
          </Sheet>
          <Sheet open="Cancel" look="danger" size="small" danger title="Cancel this visit?" action={cancelAppointmentAction} submit="Cancel visit">
            {hidden}
            <TextArea name="reason" label="Reason" hint="The customer reads it." required maxLength={300} rows={2} />
          </Sheet>
        </div>
      )}
      <Panel>
        <Facts
          facts={[
            {
              label: 'Customer',
              value: (
                <Link href={`/staff/customers?id=${customer.id}`} className={linkLook}>
                  {customer.name}
                </Link>
              ),
            },
            { label: 'Phone', value: customer.phone ?? 'Not given' },
            { label: 'Received by', value: visit.staff ?? 'Nobody yet' },
          ]}
        />
      </Panel>
      <Panel title="What it is about">
        <PanelBody>
          <p className="whitespace-pre-line">{visit.topic}</p>
        </PanelBody>
      </Panel>
      {visit.cancelReason && (
        <Panel title="Why it was cancelled">
          <PanelBody>{visit.cancelReason}</PanelBody>
        </Panel>
      )}
    </div>
  );
}
