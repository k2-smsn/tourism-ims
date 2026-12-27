import type { Metadata } from 'next';
import { listOwnLeave } from '@/modules/employees';
import { addDays, today } from '@/platform/clock';
import { Field, TextArea } from '@/ui/field';
import { Empty, Line, Lines, Panel } from '@/ui/panel';
import { Sheet } from '@/ui/sheet';
import { Status } from '@/ui/status';
import { leaveStates } from '../../_lib/labels';
import { requirePageFor } from '../../_lib/session';
import { showDates } from '../../_lib/words';
import { PageTitle, SignedInFrame } from '../../_parts/signed-in-frame';
import { cancelLeaveAction, requestLeaveAction } from './actions';

export const metadata: Metadata = { title: 'My leave' };

export default async function LeavePage() {
  const actor = await requirePageFor('leave.request');
  const leaves = await listOwnLeave(actor);
  return (
    <SignedInFrame actor={actor}>
      <PageTitle
        intro="The manager answers each request."
        action={
          <Sheet open="Ask for leave" title="Ask for leave" action={requestLeaveAction} submit="Send request">
            <Field name="from" label="First day" type="date" min={today()} max={addDays(today(), 365)} required />
            <Field name="to" label="Last day" type="date" min={today()} hint="Up to 60 days at once." required />
            <TextArea name="reason" label="Reason" required maxLength={300} rows={3} />
          </Sheet>
        }
      >
        My leave
      </PageTitle>
      <div className="max-w-3xl">
        <Panel>
          {leaves.length === 0 ? (
            <Empty title="No leave yet" />
          ) : (
            <Lines>
              {leaves.map((leave) => (
                <Line key={leave.id} className="justify-between">
                  <span className="min-w-0 flex-1 basis-64">
                    <span className="block font-semibold">{showDates(leave.startsOn, leave.endsOn)}</span>
                    <span className="block text-[0.9375rem] text-soft">{leave.reason}</span>
                    {leave.answer && <span className="block text-[0.9375rem]">Manager: {leave.answer}</span>}
                  </span>
                  <Status tone={leaveStates[leave.status].tone}>{leaveStates[leave.status].label}</Status>
                  {['pending', 'approved'].includes(leave.status) && leave.startsOn > today() && (
                    <Sheet open="Cancel" look="quiet" size="small" danger title="Cancel this leave?" action={cancelLeaveAction} submit="Cancel my leave">
                      <input type="hidden" name="leaveId" value={leave.id} />
                    </Sheet>
                  )}
                </Line>
              ))}
            </Lines>
          )}
        </Panel>
      </div>
    </SignedInFrame>
  );
}
