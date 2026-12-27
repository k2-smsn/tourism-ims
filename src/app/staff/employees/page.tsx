import type { Metadata } from 'next';
import { roleNames } from '@/modules/access';
import { listEmployees, listLeaveRequests } from '@/modules/employees';
import { Field, SelectField } from '@/ui/field';
import { Empty, Line, Lines, Panel } from '@/ui/panel';
import { Sheet } from '@/ui/sheet';
import { Status } from '@/ui/status';
import { requirePageFor } from '../../_lib/session';
import { plural, showDates } from '../../_lib/words';
import { PageTitle, SignedInFrame } from '../../_parts/signed-in-frame';
import { answerLeaveAction } from '../leave/actions';

export const metadata: Metadata = { title: 'Employees' };

export default async function EmployeesPage() {
  const actor = await requirePageFor('employees.view');
  const employees = await listEmployees(actor);
  const requests = actor.permissions.has('leave.answer') ? await listLeaveRequests(actor) : [];
  return (
    <SignedInFrame actor={actor}>
      <PageTitle intro="The administrator adds people and changes their role.">Employees</PageTitle>
      <div className="grid max-w-3xl gap-10">
        {requests.length > 0 && (
          <Panel title="Leave to answer">
            <Lines>
              {requests.map((leave) => (
                <Line key={leave.id} className="justify-between">
                  <span className="min-w-0 flex-1 basis-64">
                    <span className="block font-semibold">{leave.name}</span>
                    <span className="block">{showDates(leave.startsOn, leave.endsOn)}</span>
                    <span className="block text-[0.9375rem] text-soft">{leave.reason}</span>
                  </span>
                  <Sheet open="Answer" size="small" title={`Answer ${leave.name}`} intro={showDates(leave.startsOn, leave.endsOn)} action={answerLeaveAction} submit="Send answer">
                    <input type="hidden" name="leaveId" value={leave.id} />
                    <SelectField
                      name="decision"
                      label="Answer"
                      choose="Choose one"
                      options={[
                        { value: 'approved', label: 'Approve' },
                        { value: 'rejected', label: 'Do not approve' },
                      ]}
                      required
                    />
                    <Field name="answer" label="Note" hint="Needed when you do not approve." maxLength={300} />
                  </Sheet>
                </Line>
              ))}
            </Lines>
          </Panel>
        )}
        <Panel title="Everybody" note={plural(employees.length, 'person', 'people')}>
          {employees.length === 0 ? (
            <Empty title="Nobody yet" />
          ) : (
            <Lines>
              {employees.map((employee) => (
                <Line key={employee.accountId} className="justify-between">
                  <span className="min-w-0 flex-1 basis-56">
                    <span className="block font-semibold">{employee.name}</span>
                    <span className="block text-[0.9375rem] text-soft">{roleNames[employee.role]}</span>
                  </span>
                  <span className="text-[0.9375rem]">
                    {employee.leaves.map((leave) => (
                      <span key={leave.id} className="block">
                        Away {showDates(leave.startsOn, leave.endsOn)}
                      </span>
                    ))}
                  </span>
                  {employee.status === 'invited' && <Status tone="waiting">Has not signed in yet</Status>}
                </Line>
              ))}
            </Lines>
          )}
        </Panel>
      </div>
    </SignedInFrame>
  );
}
