import type { Metadata } from 'next';
import { reportTrips } from '@/modules/reports';
import { showMoney } from '@/platform/money';
import { showDates } from '@/platform/words';
import { Empty, Facts, Panel } from '@/ui/panel';
import { Bar, Table } from '@/ui/table';
import { requirePageFor } from '../../_lib/session';
import { periodIn, PeriodChoices } from '../../_parts/period-choices';
import { PageTitle, SignedInFrame } from '../../_parts/signed-in-frame';

export const metadata: Metadata = { title: 'Trip report' };

const seatsOf = ({ seats, seatsTaken }: { seats: number; seatsTaken: number }) => (seats === 0 ? 'No departures' : `${seatsTaken} of ${seats}`);

export default async function TripReportPage({ searchParams }: PageProps<'/staff/trip-report'>) {
  const actor = await requirePageFor('reports.trips');
  const query = await searchParams;
  const { from, to, services, total, quotations } = await reportTrips(actor, { period: periodIn(query) });
  const most = Math.max(1, ...services.map((service) => service.price));
  return (
    <SignedInFrame actor={actor}>
      <PageTitle intro={showDates(from, to)}>Trip report</PageTitle>
      <div className="grid max-w-5xl gap-8">
        <PeriodChoices path="/staff/trip-report" query={query} />
        <Panel title="Services" note="Trips count on the day they were booked, and seats on the day the tour leaves. Cancelled trips are only in their own column.">
          {services.length === 0 ? (
            <Empty title="Nothing in this period" />
          ) : (
            <Table
              label="What was booked"
              head={['Service', 'Price of the trips', 'Trips', 'People', 'Cancelled', 'Seats taken']}
              foot={
                <tr>
                  <th scope="row">Together</th>
                  <td className="whitespace-nowrap">{showMoney(total.price)}</td>
                  <td>{total.trips}</td>
                  <td>{total.people}</td>
                  <td>{total.cancelled}</td>
                  <td className="whitespace-nowrap">{seatsOf(total)}</td>
                </tr>
              }
            >
              {services.map((service) => (
                <tr key={service.serviceId}>
                  <th scope="row" className="w-2/5 min-w-52 font-medium">
                    <span className="mb-1.5 block">{service.name}</span>
                    <Bar share={service.price / most} />
                  </th>
                  <td className="whitespace-nowrap">{showMoney(service.price)}</td>
                  <td>{service.trips}</td>
                  <td>{service.people}</td>
                  <td>{service.cancelled}</td>
                  <td className="whitespace-nowrap">{seatsOf(service)}</td>
                </tr>
              ))}
            </Table>
          )}
        </Panel>
        <Panel title="Prices on request">
          <Facts
            facts={[
              { label: 'Customers asked', value: quotations.asked },
              { label: 'Became a trip', value: quotations.accepted },
            ]}
          />
        </Panel>
      </div>
    </SignedInFrame>
  );
}
