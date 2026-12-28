import type { Metadata } from 'next';
import { Link } from '@/ui/link';
import type { Actor } from '@/modules/access';
import { findInvoice } from '@/modules/billing';
import { findBooking, listBookings, type BookingView, type ChangeRequest } from '@/modules/bookings';
import { proofsOfInvoice } from '@/modules/payment-proofs';
import { readinessOf } from '@/modules/readiness';
import { readSettings } from '@/modules/settings';
import { showMoney } from '@/platform/money';
import { plural, showDate, showDates, showMoment, showShortDate } from '@/platform/words';
import { CheckField, Field, SelectField, TextArea } from '@/ui/field';
import { Empty, Facts, Line, LineLink, Lines, Panel } from '@/ui/panel';
import { Sheet } from '@/ui/sheet';
import { Status } from '@/ui/status';
import { bookingStates, requestStates } from '../../_lib/labels';
import { idOf, pageNumber, valueOf, withQuery } from '../../_lib/query';
import { requirePageFor } from '../../_lib/session';
import { DayField } from '../../_parts/day-field';
import { Choices, Pages, SearchBox } from '../../_parts/filters';
import { BalancePanel, PaySheet, ProofsPanel } from '../../_parts/money-parts';
import { ReadinessPanel } from '../../_parts/readiness-parts';
import { PageTitle, SignedInFrame } from '../../_parts/signed-in-frame';
import { SplitView } from '../../_parts/split-view';
import { TravelersPanel } from '../../_parts/traveler-parts';
import { linkLook } from '../../_parts/step-frame';
import { answerRequestAction, cancelBookingAction, confirmBookingAction, moveBookingAction } from './actions';

export const metadata: Metadata = { title: 'Bookings' };

const path = '/staff/bookings';

export default async function BookingsPage({ searchParams }: PageProps<'/staff/bookings'>) {
  const actor = await requirePageFor('bookings.view');
  const query = await searchParams;
  const { bookings, total, page, pages } = await listBookings(actor, {
    search: valueOf(query, 'search'),
    status: valueOf(query, 'status'),
    page: pageNumber(query),
  });
  const id = idOf(query);
  const chosen = id ? await findBooking(actor, id) : null;
  return (
    <SignedInFrame actor={actor}>
      <PageTitle intro={actor.permissions.has('bookings.manage') ? 'To book for somebody, open the customer first.' : undefined}>Bookings</PageTitle>
      <SplitView
        back={withQuery(path, query, { id: '' })}
        empty="Choose a booking to see its trip and money."
        detail={chosen && <BookingDetail actor={actor} {...chosen} />}
        list={
          <>
            <SearchBox path={path} query={query} label="Search customer or number" keep={['status']} />
            <Choices
              path={path}
              query={query}
              name="status"
              label="State"
              options={[
                { value: '', label: 'All' },
                { value: 'requests', label: 'With a request' },
                { value: 'pending', label: 'Unpaid' },
                { value: 'confirmed', label: 'Confirmed' },
                { value: 'completed', label: 'Completed' },
                { value: 'cancelled', label: 'Cancelled' },
              ]}
            />
            <Panel note={plural(total, 'booking')}>
              {bookings.length === 0 ? (
                <Empty title="No bookings found" />
              ) : (
                <Lines>
                  {bookings.map((booking) => (
                    <LineLink key={booking.id} href={withQuery(path, query, { id: String(booking.id) })} current={booking.id === chosen?.booking.id}>
                      <span className="flex items-center justify-between gap-3">
                        <span className="min-w-0">
                          <span className="block truncate font-semibold">{booking.customer.name}</span>
                          <span className="block truncate text-[0.9375rem] text-soft">
                            {showShortDate(booking.startsOn)}, {booking.service.name}
                          </span>
                        </span>
                        <Status tone={bookingStates[booking.status].tone}>{bookingStates[booking.status].label}</Status>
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

async function BookingDetail({ actor, booking, requests }: { actor: Actor; booking: BookingView; requests: ChangeRequest[] }) {
  const { service, customer, balance } = booking;
  const active = booking.status === 'pending' || booking.status === 'confirmed';
  const manages = active && actor.permissions.has('bookings.manage');
  // Staff send a payment only for somebody who cannot do it online.
  const sends = active && customer.accountId === null && actor.permissions.has('payments.send');
  const invoice = sends ? await findInvoice(actor, booking.invoiceId) : null;
  const { rescheduleFee } = await readSettings();
  const readiness = await readinessOf(actor, booking.id);
  const hidden = <input type="hidden" name="bookingId" value={booking.id} />;
  const fee = <CheckField name="fee" label={`Add the fee of ${showMoney(rescheduleFee)}`} />;
  return (
    <div className="grid gap-8" key={`${booking.id} ${booking.status} ${booking.startsOn}`}>
      <div className="px-1">
        <Status tone={bookingStates[booking.status].tone}>{bookingStates[booking.status].label}</Status>
        <h2 className="mt-2 text-2xl">{service.name}</h2>
      </div>
      {requests
        .filter(({ status }) => status === 'pending')
        .map((request) => (
          <div key={request.id} className="grid gap-3 rounded-panel bg-accent/20 p-5">
            <p className="text-lg font-semibold">
              {customer.name} asks to {request.kind === 'move' ? `move the trip to ${showDate(request.startsOn ?? '')}` : 'cancel the trip'}
            </p>
            <p>{request.reason}</p>
            {manages && (
              <div>
                <Sheet open="Answer" size="small" title="Answer the request" intro={request.kind === 'cancel' ? 'Saying yes cancels the trip now and plans the refund by the days before travel.' : 'Saying yes moves the trip now.'} action={answerRequestAction} submit="Send answer">
                  <input type="hidden" name="requestId" value={request.id} />
                  <SelectField
                    name="decision"
                    label="Answer"
                    choose="Choose one"
                    options={[
                      { value: 'approved', label: 'Yes, do it' },
                      { value: 'rejected', label: 'No' },
                    ]}
                    required
                  />
                  <Field name="answer" label="Note to the customer" hint="Needed when the answer is no." maxLength={300} />
                  {request.kind === 'move' && fee}
                </Sheet>
              </div>
            )}
          </div>
        ))}
      {readiness && <ReadinessPanel readiness={readiness} reader="staff" />}
      <Panel>
        <Facts
          facts={[
            { label: 'Booking number', value: booking.id },
            {
              label: 'Customer',
              value: (
                <Link className={linkLook} href={`/staff/customers?id=${customer.id}`}>
                  {customer.name}
                </Link>
              ),
            },
            { label: 'Dates', value: showDates(booking.startsOn, booking.endsOn) },
            ...(booking.movedFrom ? [{ label: 'Moved from', value: showDate(booking.movedFrom) }] : []),
            { label: 'People', value: booking.people },
            ...(booking.status === 'pending' && balance.paid === 0 ? [{ label: 'Seats kept until', value: showMoment(booking.heldUntil) }] : []),
            ...(booking.note ? [{ label: 'Note', value: <span className="whitespace-pre-line">{booking.note}</span> }] : []),
            ...(booking.cancelReason ? [{ label: 'Cancelled because', value: booking.cancelReason }] : []),
          ]}
        />
      </Panel>
      {manages && (
        <div className="flex flex-wrap gap-3">
          {booking.status === 'pending' && (
            <Sheet open="Confirm without payment" look="quiet" size="small" title="Confirm without a payment?" intro="The seats are kept, and the money is still owed. Your reason stays in the audit trail." action={confirmBookingAction} submit="Confirm the trip">
              {hidden}
              <Field name="reason" label="Reason" required maxLength={300} />
            </Sheet>
          )}
          <Sheet open="Move" look="quiet" size="small" title="Move this trip" intro="Seats and payment days move with it." action={moveBookingAction} submit="Move the trip">
            {hidden}
            <DayField service={service} except={booking.departureId} />
            {fee}
          </Sheet>
          <Sheet open="Cancel" look="danger" size="small" danger title="Cancel this trip?" intro="The seats go back, and the refund is planned now. This cannot be undone." action={cancelBookingAction} submit="Cancel the trip">
            {hidden}
            <SelectField
              name="by"
              label="Who cancels?"
              choose="Choose one"
              options={[
                { value: 'customer', label: 'The customer, refund by the days before travel' },
                { value: 'agency', label: 'The agency, everything goes back' },
              ]}
              required
            />
            <TextArea name="reason" label="Reason, as the customer reads it" required maxLength={300} rows={3} />
          </Sheet>
        </div>
      )}
      <TravelersPanel actor={actor} booking={booking} />
      <BalancePanel balance={balance} action={invoice && <PaySheet invoice={invoice} balance={balance} />} />
      <ProofsPanel proofs={await proofsOfInvoice(actor, booking.invoiceId)} />
      {requests.some(({ status }) => status !== 'pending') && (
        <Panel title="Earlier requests">
          <Lines>
            {requests
              .filter(({ status }) => status !== 'pending')
              .map((request) => (
                <Line key={request.id} className="justify-between">
                  <span>
                    <span className="block font-semibold">{request.kind === 'move' ? `Move to ${showDate(request.startsOn ?? '')}` : 'Cancel'}</span>
                    {request.answer && <span className="block text-[0.9375rem] text-soft">{request.answer}</span>}
                  </span>
                  <Status tone={requestStates[request.status].tone}>{requestStates[request.status].label}</Status>
                </Line>
              ))}
          </Lines>
        </Panel>
      )}
    </div>
  );
}
