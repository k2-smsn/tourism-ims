import type { Metadata } from 'next';
import type { Actor } from '@/modules/access';
import { findInvoice, listInvoices, type InvoiceView, type Refund } from '@/modules/billing';
import { proofsOfInvoice } from '@/modules/payment-proofs';
import { showMoney } from '@/platform/money';
import { plural, showDay } from '@/platform/words';
import { Field, SelectField } from '@/ui/field';
import { Empty, Line, LineLink, Lines, Panel } from '@/ui/panel';
import { Sheet } from '@/ui/sheet';
import { Status, type Tone } from '@/ui/status';
import { idOf, pageNumber, valueOf, withQuery } from '../../_lib/query';
import { requirePageFor } from '../../_lib/session';
import { Choices, Pages, SearchBox } from '../../_parts/filters';
import { BalancePanel, PriceLines, ProofsPanel } from '../../_parts/money-parts';
import { PageTitle, SignedInFrame } from '../../_parts/signed-in-frame';
import { SplitView } from '../../_parts/split-view';
import { addChargeAction, releaseRefundAction } from './actions';

export const metadata: Metadata = { title: 'Invoices' };

const path = '/staff/invoices';

export default async function InvoicesPage({ searchParams }: PageProps<'/staff/invoices'>) {
  const actor = await requirePageFor('invoices.view');
  const query = await searchParams;
  const { invoices, total, page, pages } = await listInvoices(actor, {
    search: valueOf(query, 'search'),
    show: valueOf(query, 'show'),
    page: pageNumber(query),
  });
  const id = idOf(query);
  const chosen = id ? await findInvoice(actor, id) : null;
  return (
    <SignedInFrame actor={actor}>
      <PageTitle>Invoices</PageTitle>
      <SplitView
        back={withQuery(path, query, { id: '' })}
        empty="Choose an invoice to see what is paid and owed."
        detail={chosen && <InvoiceDetail actor={actor} invoice={chosen} />}
        list={
          <>
            <SearchBox path={path} query={query} label="Search customer or trip" keep={['show']} />
            <Choices
              path={path}
              query={query}
              name="show"
              label="Show"
              options={[
                { value: '', label: 'All' },
                { value: 'refunds', label: 'Refund to send' },
                { value: 'cancelled', label: 'Cancelled' },
              ]}
            />
            <Panel note={plural(total, 'invoice')}>
              {invoices.length === 0 ? (
                <Empty title="No invoices found" />
              ) : (
                <Lines>
                  {invoices.map((invoice) => (
                    <LineLink key={invoice.id} href={withQuery(path, query, { id: String(invoice.id) })} current={invoice.id === chosen?.id}>
                      <span className="flex items-center justify-between gap-3">
                        <span className="min-w-0">
                          <span className="block truncate font-semibold">{invoice.customer}</span>
                          <span className="block truncate text-[0.9375rem] text-soft">{invoice.title}</span>
                        </span>
                        <span className="whitespace-nowrap text-right text-[0.9375rem]">
                          {invoice.status === 'cancelled' ? 'Cancelled' : invoice.balance.owed > 0 ? `${showMoney(invoice.balance.owed)} left` : 'Paid'}
                        </span>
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

const refundStates: Record<Refund['status'], { tone: Tone; label: string }> = {
  pending: { tone: 'waiting', label: 'To send' },
  released: { tone: 'good', label: 'Sent' },
  replaced: { tone: 'over', label: 'Replaced' },
};

async function InvoiceDetail({ actor, invoice }: { actor: Actor; invoice: InvoiceView }) {
  const manages = actor.permissions.has('invoices.manage');
  return (
    <div className="grid gap-8" key={invoice.id}>
      <div className="px-1">
        {invoice.status === 'cancelled' && <Status tone="bad">Cancelled</Status>}
        <h2 className="mt-1 text-2xl">{invoice.customer}</h2>
        <p className="text-soft">
          {invoice.title}. Invoice {invoice.id}, {showDay(invoice.createdAt)}
        </p>
      </div>
      <BalancePanel
        balance={invoice.balance}
        action={
          manages &&
          invoice.status === 'open' && (
            <Sheet key={invoice.lines.length} open="Change the price" look="quiet" size="small" title="Change the price" action={addChargeAction} submit="Save">
              <input type="hidden" name="invoiceId" value={invoice.id} />
              <SelectField
                name="kind"
                label="Kind"
                options={[
                  { value: 'charge', label: 'Extra charge' },
                  { value: 'discount', label: 'Discount' },
                ]}
                required
              />
              <Field name="label" label="What for?" hint="The customer reads it on the invoice." required maxLength={200} />
              <Field name="amount" label="Amount in pesos" inputMode="decimal" required />
            </Sheet>
          )
        }
      />
      {invoice.refunds.length > 0 && (
        <Panel title="Refunds">
          <Lines>
            {invoice.refunds.map((refund) => (
              <Line key={refund.id} className="justify-between">
                <span className="min-w-0 flex-1 basis-52">
                  <span className="block font-semibold">{showMoney(refund.amount)}</span>
                  <span className="block text-[0.9375rem] text-soft">
                    Because {refund.reason}
                    {refund.reference && `. Reference ${refund.reference}`}
                  </span>
                </span>
                {refund.status === 'pending' && manages ? (
                  <Sheet open="Mark as sent" size="small" title={`${showMoney(refund.amount)} was sent?`} intro="Send the money first. This cannot be undone." action={releaseRefundAction} submit="It was sent">
                    <input type="hidden" name="refundId" value={refund.id} />
                    <Field name="reference" label="Reference number of the transfer" autoComplete="off" required maxLength={100} />
                  </Sheet>
                ) : (
                  <Status tone={refundStates[refund.status].tone}>{refundStates[refund.status].label}</Status>
                )}
              </Line>
            ))}
          </Lines>
        </Panel>
      )}
      <PriceLines invoice={invoice} />
      <ProofsPanel proofs={actor.permissions.has('payments.view') ? await proofsOfInvoice(actor, invoice.id) : []} />
    </div>
  );
}
