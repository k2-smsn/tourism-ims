import type { Metadata } from 'next';
import { reportMoney } from '@/modules/reports';
import { showMoney } from '@/platform/money';
import { showDates, showMonth } from '@/platform/words';
import { Facts, Panel } from '@/ui/panel';
import { Bar, Table } from '@/ui/table';
import { requirePageFor } from '../../_lib/session';
import { periodIn, PeriodChoices } from '../../_parts/period-choices';
import { PageTitle, SignedInFrame } from '../../_parts/signed-in-frame';

export const metadata: Metadata = { title: 'Money report' };

export default async function MoneyReportPage({ searchParams }: PageProps<'/staff/money-report'>) {
  const actor = await requirePageFor('reports.money');
  const query = await searchParams;
  const { from, to, months, received, refunded, open } = await reportMoney(actor, { period: periodIn(query) });
  const most = Math.max(1, ...months.map((month) => month.received));
  return (
    <SignedInFrame actor={actor}>
      <PageTitle intro={showDates(from, to)}>Money report</PageTitle>
      <div className="grid max-w-4xl gap-8">
        <PeriodChoices path="/staff/money-report" query={query} />
        <div className="px-1">
          <p className="text-soft">Received, after what was sent back</p>
          <p className="text-4xl font-semibold tracking-tight">{showMoney(received - refunded)}</p>
        </div>
        <Panel title="Month by month" note="Counted on the day accounting verified a payment or released a refund.">
          <Table
            label="Money of each month"
            head={['Month', 'Received', 'Sent back']}
            foot={
              <tr>
                <th scope="row">Together</th>
                <td className="whitespace-nowrap">{showMoney(received)}</td>
                <td className="whitespace-nowrap">{showMoney(refunded)}</td>
              </tr>
            }
          >
            {months.map((month) => (
              <tr key={month.month}>
                <th scope="row" className="w-1/2 font-medium">
                  <span className="mb-1.5 block whitespace-nowrap">{showMonth(month.month)}</span>
                  <Bar share={month.received / most} />
                </th>
                <td className="whitespace-nowrap">{showMoney(month.received)}</td>
                <td className="whitespace-nowrap">{showMoney(month.refunded)}</td>
              </tr>
            ))}
          </Table>
        </Panel>
        <Panel title="Open today" note="These numbers do not depend on the period.">
          <Facts
            facts={[
              { label: 'Customers still owe', value: showMoney(open.owed) },
              { label: 'Of that, already late', value: showMoney(open.late) },
              { label: 'Payments to check', value: showMoney(open.waiting) },
              { label: 'Refunds to send', value: showMoney(open.refunding) },
            ]}
          />
        </Panel>
      </div>
    </SignedInFrame>
  );
}
