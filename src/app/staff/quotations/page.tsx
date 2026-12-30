import type { Metadata } from 'next';
import { Link } from '@/ui/link';
import type { Actor } from '@/modules/access';
import { DAYS_VALID, findQuotation, listQuotations, type QuotationView } from '@/modules/quotations';
import { showMoney } from '@/platform/money';
import { plural, showShortDate } from '@/platform/words';
import { Field, TextArea } from '@/ui/field';
import { Empty, LineLink, Lines, Panel } from '@/ui/panel';
import { Sheet } from '@/ui/sheet';
import { Status } from '@/ui/status';
import { quotationStates } from '../../_lib/labels';
import { idOf, pageNumber, valueOf, withQuery } from '../../_lib/query';
import { requirePageFor } from '../../_lib/session';
import { Choices, Pages, SearchBox } from '../../_parts/filters';
import { QuotationFacts } from '../../_parts/quotation-parts';
import { PageTitle, SignedInFrame } from '../../_parts/signed-in-frame';
import { SplitView } from '../../_parts/split-view';
import { linkLook } from '../../_parts/step-frame';
import { acceptQuotationAction, declineQuotationAction } from '../../my-trips/quotations/actions';
import { sendQuotationAction } from './actions';

export const metadata: Metadata = { title: 'Quotations' };

const path = '/staff/quotations';

export default async function QuotationsPage({ searchParams }: PageProps<'/staff/quotations'>) {
  const actor = await requirePageFor('quotations.view');
  const query = await searchParams;
  const { quotations, total, page, pages } = await listQuotations(actor, {
    search: valueOf(query, 'search'),
    state: valueOf(query, 'state'),
    page: pageNumber(query),
  });
  const id = idOf(query);
  const chosen = id ? await findQuotation(actor, id) : null;
  return (
    <SignedInFrame actor={actor}>
      <PageTitle>Quotations</PageTitle>
      <SplitView
        back={withQuery(path, query, { id: '' })}
        empty="Choose a request to see what the customer has in mind."
        detail={chosen && <QuotationDetail actor={actor} quotation={chosen} />}
        list={
          <>
            <SearchBox path={path} query={query} label="Search customer" keep={['state']} />
            <Choices
              path={path}
              query={query}
              name="state"
              label="State"
              options={[
                { value: '', label: 'All' },
                { value: 'requested', label: 'To price' },
                { value: 'sent', label: 'Sent' },
                { value: 'expired', label: 'Expired' },
                { value: 'accepted', label: 'Accepted' },
                { value: 'declined', label: 'Declined' },
              ]}
            />
            <Panel note={plural(total, 'quotation')}>
              {quotations.length === 0 ? (
                <Empty title="No quotations found" />
              ) : (
                <Lines>
                  {quotations.map((quotation) => (
                    <LineLink key={quotation.id} href={withQuery(path, query, { id: String(quotation.id) })} current={quotation.id === chosen?.id}>
                      <span className="flex items-center justify-between gap-3">
                        <span className="min-w-0">
                          <span className="block truncate font-semibold">{quotation.customer.name}</span>
                          <span className="block truncate text-[0.9375rem] text-soft">
                            {showShortDate(quotation.startsOn)}, {plural(quotation.people, 'person', 'people')}
                          </span>
                        </span>
                        <Status tone={quotationStates[quotation.state].tone}>{quotationStates[quotation.state].label}</Status>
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

function QuotationDetail({ actor, quotation }: { actor: Actor; quotation: QuotationView }) {
  const { state, customer, service, amount, plan, validUntil } = quotation;
  const manages = actor.permissions.has('quotations.manage') && state !== 'accepted' && state !== 'declined';
  const hidden = <input type="hidden" name="quotationId" value={quotation.id} />;
  return (
    <div className="grid gap-8" key={`${quotation.id} ${state} ${amount} ${validUntil?.toISOString()}`}>
      <div className="px-1">
        <Status tone={quotationStates[state].tone}>{quotationStates[state].label}</Status>
        <h2 className="mt-2 text-2xl">{service.name}</h2>
        <p>
          For{' '}
          <Link className={linkLook} href={`/staff/customers?id=${customer.id}`}>
            {customer.name}
          </Link>
          {quotation.bookingId && (
            <>
              {', now '}
              <Link className={linkLook} href={`/staff/bookings?id=${quotation.bookingId}`}>
                booking {quotation.bookingId}
              </Link>
            </>
          )}
        </p>
      </div>
      {manages && (
        <div className="flex flex-wrap gap-3">
          <Sheet open={amount === null ? 'Send a price' : 'Send again'} size="small" title="Plan and price" intro={`The customer sees both. The price stays good for ${DAYS_VALID} days.`} action={sendQuotationAction} submit="Send to the customer">
            {hidden}
            <Field name="amount" label={`Price for all ${plural(quotation.people, 'person', 'people')}, in pesos`} inputMode="decimal" defaultValue={amount === null ? '' : (amount / 100).toFixed(2)} required />
            <TextArea name="plan" label="The plan" hint="What is included, day by day." defaultValue={plan ?? ''} required maxLength={4000} rows={8} />
          </Sheet>
          {state === 'sent' && amount !== null && !customer.online && (
            <Sheet open="Customer accepts" look="quiet" size="small" title={`${customer.name} accepts ${showMoney(amount)}?`} intro="This customer cannot do it online, so you accept the price for them. The trip is booked now." action={acceptQuotationAction} submit="Book the trip">
              {hidden}
              <input type="hidden" name="validUntil" value={validUntil?.toISOString()} />
            </Sheet>
          )}
          <Sheet open="Decline" look="danger" size="small" danger title="Decline this request?" action={declineQuotationAction} submit="Decline it">
            {hidden}
            <Field name="reason" label="Reason, as the customer reads it" required maxLength={300} />
          </Sheet>
        </div>
      )}
      <QuotationFacts quotation={quotation} />
    </div>
  );
}
