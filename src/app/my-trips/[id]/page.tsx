import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { findOwnInvoice } from '@/modules/billing';
import { findOwnTrip, FULL_REFUND_DAYS, HALF_REFUND_DAYS, isActive, type BookingView, type ChangeRequest } from '@/modules/bookings';
import { proofsOfInvoice } from '@/modules/payment-proofs';
import { readinessOf } from '@/modules/readiness';
import { showMoney } from '@/platform/money';
import { plural, showDate, showDates, showMoment } from '@/platform/words';
import { TextArea } from '@/ui/field';
import { Facts, Line, Lines, Panel } from '@/ui/panel';
import { Scene } from '@/ui/scene';
import { Sheet } from '@/ui/sheet';
import { Status } from '@/ui/status';
import { bookingStates, documentNames, requestStates } from '../../_lib/labels';
import { requirePageFor } from '../../_lib/session';
import { DayField } from '../../_parts/day-field';
import { BalancePanel, PaySheet, PriceLines, ProofsPanel } from '../../_parts/money-parts';
import { ReadinessPanel } from '../../_parts/readiness-parts';
import { SignedInFrame } from '../../_parts/signed-in-frame';
import { TravelersPanel } from '../../_parts/traveler-parts';
import { cancelOwnTripAction, requestChangeAction } from '../actions';

export const metadata: Metadata = { title: 'My trip' };

export default async function MyTripPage({ params }: PageProps<'/my-trips/[id]'>) {
  const actor = await requirePageFor('trips.own');
  const { id } = await params;
  const found = /^[1-9]\d{0,14}$/.test(id) ? await findOwnTrip(actor, id) : null;
  if (!found) notFound();
  const { booking, requests } = found;
  const [invoice, proofs, readiness] = await Promise.all([
    findOwnInvoice(actor, booking.invoiceId),
    proofsOfInvoice(actor, booking.invoiceId),
    readinessOf(actor, booking.id),
  ]);
  if (!invoice) notFound();
  const { service, balance } = booking;
  const active = isActive(booking);
  return (
    <SignedInFrame actor={actor}>
      <Scene name={service.scene} sizes="(min-width: 1024px) 70vw, 94vw" first className={`h-48 w-full rounded-panel sm:h-64 ${booking.status === 'cancelled' ? 'grayscale' : ''}`} />
      <div className="mb-10 mt-6 flex flex-wrap items-end justify-between gap-5">
        <div>
          <Status tone={bookingStates[booking.status].tone}>{bookingStates[booking.status].label}</Status>
          <h1 className="mt-2 text-4xl sm:text-5xl">{service.name}</h1>
          <p className="mt-2 text-lg text-soft">
            {showDates(booking.startsOn, booking.endsOn)}, {plural(booking.people, 'person', 'people')}
          </p>
        </div>
        {active && actor.permissions.has('payments.send') && <PaySheet invoiceId={invoice.id} balance={balance} />}
      </div>
      <NextStep booking={booking} />
      <div className="grid items-start gap-10 lg:grid-cols-2">
        <div className="grid gap-10">
          {readiness && <ReadinessPanel readiness={readiness} reader="customer" />}
          <BalancePanel balance={balance} />
          <ProofsPanel proofs={proofs} />
          {invoice.lines.length > 1 && <PriceLines invoice={invoice} />}
        </div>
        <div className="grid gap-10">
          <TravelersPanel actor={actor} booking={booking} />
          <Panel title="Your trip">
            <Facts
              facts={[
                { label: 'Booking number', value: booking.id },
                { label: 'Place', value: service.place },
                { label: 'Bring', value: service.documents.map((document) => documentNames[document]).join(', ') || 'No documents needed' },
                ...(booking.movedFrom ? [{ label: 'Moved from', value: showDate(booking.movedFrom) }] : []),
                ...(booking.note ? [{ label: 'Your note', value: <span className="whitespace-pre-line">{booking.note}</span> }] : []),
                ...(booking.cancelReason ? [{ label: 'Cancelled because', value: booking.cancelReason }] : []),
              ]}
            />
          </Panel>
          <Requests requests={requests} />
          {active && <Changes booking={booking} waiting={requests.some(({ status }) => status === 'pending')} />}
        </div>
      </div>
    </SignedInFrame>
  );
}

// One sentence that says who has to act now.
function NextStep({ booking }: { booking: BookingView }) {
  const { status, balance, heldUntil } = booking;
  if (status !== 'pending') return null;
  const text =
    balance.waiting > 0
      ? 'Thank you. We compare your payment with the bank and confirm the trip after that.'
      : balance.paid > 0
        ? 'Part of the first payment is here. The trip is confirmed when the rest arrives.'
        : `Your seats are kept until ${showMoment(heldUntil)}. The first payment confirms the trip.`;
  return <p className="mb-10 rounded-panel bg-accent/20 px-5 py-4 text-lg font-medium">{text}</p>;
}

function Requests({ requests }: { requests: ChangeRequest[] }) {
  if (requests.length === 0) return null;
  return (
    <Panel title="Your requests">
      <Lines>
        {requests.map((request) => (
          <Line key={request.id} className="justify-between">
            <span className="min-w-0 flex-1 basis-52">
              <span className="block font-semibold">{request.kind === 'move' ? `Move to ${showDate(request.startsOn ?? '')}` : 'Cancel the trip'}</span>
              <span className="block text-[0.9375rem] text-soft">{request.reason}</span>
              {request.answer && <span className="block text-[0.9375rem]">Office: {request.answer}</span>}
            </span>
            <Status tone={requestStates[request.status].tone}>{requestStates[request.status].label}</Status>
          </Line>
        ))}
      </Lines>
    </Panel>
  );
}

function Changes({ booking, waiting }: { booking: BookingView; waiting: boolean }) {
  const hidden = <input type="hidden" name="bookingId" value={booking.id} />;
  const { paid } = booking.balance;
  if (waiting) return null;
  return (
    <Panel title="Change of plans?" note={`Until ${FULL_REFUND_DAYS} days before travel you get everything back, and until ${HALF_REFUND_DAYS} days half. After that nothing goes back.`}>
      <div className="flex flex-wrap gap-3 p-5">
        <Sheet open="Move the trip" look="quiet" size="small" title="Move the trip" intro="The office checks the seats and answers. Moving can cost a fee." action={requestChangeAction} submit="Send request">
          {hidden}
          <input type="hidden" name="kind" value="move" />
          <DayField service={booking.service} except={booking.departureId} />
          <TextArea name="reason" label="Why?" required maxLength={300} rows={3} />
        </Sheet>
        {booking.status === 'pending' && paid === 0 ? (
          <Sheet open="Cancel the trip" look="danger" size="small" danger title="Cancel this trip?" intro="You have not paid anything, so it is cancelled at once and the seats go to other people." action={cancelOwnTripAction} submit="Cancel the trip">
            {hidden}
          </Sheet>
        ) : (
          <Sheet open="Cancel the trip" look="danger" size="small" danger title="Ask to cancel?" intro={`You paid ${showMoney(paid)}. The office answers, and the days before travel decide how much goes back.`} action={requestChangeAction} submit="Send request">
            {hidden}
            <input type="hidden" name="kind" value="cancel" />
            <TextArea name="reason" label="Why?" required maxLength={300} rows={3} />
          </Sheet>
        )}
      </div>
    </Panel>
  );
}
