import type { Metadata } from 'next';
import { listOwnAppointments, type AppointmentView } from '@/modules/appointments';
import { readSettings } from '@/modules/settings';
import { showDate, showHour } from '@/platform/words';
import { Field, TextArea } from '@/ui/field';
import { Empty, Line, Lines, Panel } from '@/ui/panel';
import { Sheet } from '@/ui/sheet';
import { Status } from '@/ui/status';
import { appointmentStates } from '../_lib/labels';
import { requirePageFor } from '../_lib/session';
import { PageTitle, SignedInFrame } from '../_parts/signed-in-frame';
import { VisitFields } from '../_parts/visit-fields';
import { askForAppointmentAction, cancelOwnAppointmentAction } from './actions';

export const metadata: Metadata = { title: 'Office visits' };

export default async function AppointmentsPage() {
  const actor = await requirePageFor('trips.own');
  const [{ coming, past }, { officeAddress }] = await Promise.all([listOwnAppointments(actor), readSettings()]);
  return (
    <SignedInFrame actor={actor}>
      <PageTitle
        intro={`Talk about a trip in person, at ${officeAddress}.`}
        action={
          <Sheet key={coming.length} open="Ask for a visit" title="Ask for a visit" intro="Somebody from the office confirms it." action={askForAppointmentAction} submit="Send request">
            <VisitFields />
            <TextArea name="topic" label="What is it about?" required maxLength={500} rows={3} />
          </Sheet>
        }
      >
        Office visits
      </PageTitle>
      <div className="grid max-w-3xl gap-10">
        <Panel>
          {coming.length === 0 ? (
            <Empty title="No visits planned" />
          ) : (
            <Lines>
              {coming.map((visit) => (
                <VisitLine key={visit.id} visit={visit} open />
              ))}
            </Lines>
          )}
        </Panel>
        {past.length > 0 && (
          <Panel title="Before">
            <Lines>
              {past.map((visit) => (
                <VisitLine key={visit.id} visit={visit} />
              ))}
            </Lines>
          </Panel>
        )}
      </div>
    </SignedInFrame>
  );
}

function VisitLine({ visit, open = false }: { visit: AppointmentView; open?: boolean }) {
  // A visit whose day has passed without an answer needs no state that asks somebody to act.
  const state = open || visit.status === 'completed' || visit.status === 'cancelled' ? appointmentStates[visit.status] : null;
  return (
    <Line className="justify-between">
      <span className="min-w-0 flex-1 basis-64">
        <span className="block font-semibold">
          {showDate(visit.day)}, {showHour(visit.hour)}
        </span>
        <span className="block whitespace-pre-line text-[0.9375rem] text-soft">{visit.topic}</span>
        {visit.staff && visit.status === 'confirmed' && (
          <span className="block text-[0.9375rem]">
            {visit.moved && 'The office changed the time. '}
            {visit.staff} expects you.
          </span>
        )}
        {visit.cancelReason && <span className="block text-[0.9375rem]">{visit.cancelReason}</span>}
      </span>
      {state && <Status tone={state.tone}>{state.label}</Status>}
      {open && (
        <Sheet open="Cancel" look="quiet" size="small" danger title="Cancel this visit?" action={cancelOwnAppointmentAction} submit="Cancel my visit">
          <input type="hidden" name="appointmentId" value={visit.id} />
          <Field name="reason" label="Reason, if you like" maxLength={300} />
        </Sheet>
      )}
    </Line>
  );
}
