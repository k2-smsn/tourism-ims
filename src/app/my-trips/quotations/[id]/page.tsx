import type { Metadata } from 'next';
import { Link } from '@/ui/link';
import { notFound } from 'next/navigation';
import { findOwnQuotation } from '@/modules/quotations';
import { showMoney } from '@/platform/money';
import { showDates } from '@/platform/words';
import { Field } from '@/ui/field';
import { Sheet } from '@/ui/sheet';
import { Status } from '@/ui/status';
import { quotationStates } from '../../../_lib/labels';
import { requirePageFor } from '../../../_lib/session';
import { QuotationFacts } from '../../../_parts/quotation-parts';
import { SignedInFrame } from '../../../_parts/signed-in-frame';
import { linkLook } from '../../../_parts/step-frame';
import { acceptQuotationAction, declineQuotationAction } from '../actions';

export const metadata: Metadata = { title: 'Quotation' };

export default async function OwnQuotationPage({ params }: PageProps<'/my-trips/quotations/[id]'>) {
  const actor = await requirePageFor('trips.own');
  const { id } = await params;
  const quotation = /^[1-9]\d{0,14}$/.test(id) ? await findOwnQuotation(actor, id) : null;
  if (!quotation) notFound();
  const { state, service, amount } = quotation;
  const hidden = <input type="hidden" name="quotationId" value={quotation.id} />;
  return (
    <SignedInFrame actor={actor}>
      <div className="grid max-w-3xl gap-8">
        <div>
          <Status tone={quotationStates[state].tone}>{quotationStates[state].label}</Status>
          <h1 className="mt-2 text-4xl sm:text-5xl">{service.name}</h1>
          <p className="mt-2 text-lg text-soft">{showDates(quotation.startsOn, quotation.endsOn)}</p>
        </div>
        {state === 'expired' && <p className="rounded-panel bg-accent/20 px-5 py-4 text-lg font-medium">This price ran out. Travel staff can send it again. Call or write to the office.</p>}
        {quotation.bookingId && (
          <p>
            <Link className={linkLook} href={`/my-trips/${quotation.bookingId}`}>
              Open the trip
            </Link>
          </p>
        )}
        {(state === 'requested' || state === 'sent' || state === 'expired') && (
          <div className="flex flex-wrap gap-3">
            {state === 'sent' && amount !== null && (
              <Sheet open="Accept the price" title={`Accept ${showMoney(amount)}?`} intro={`This books the trip. ${service.downPaymentPercent}% confirms it, and you see how to pay on the next page.`} action={acceptQuotationAction} submit="Accept and book">
                {hidden}
                <input type="hidden" name="validUntil" value={quotation.validUntil?.toISOString()} />
              </Sheet>
            )}
            <Sheet open="Say no" look="quiet" danger title="Close this request?" intro="Nothing is booked and nothing is owed." action={declineQuotationAction} submit="Close it">
              {hidden}
              <Field name="reason" label="Why?" hint="Only if you like. It helps the office." maxLength={300} />
            </Sheet>
          </div>
        )}
        <QuotationFacts quotation={quotation} />
      </div>
    </SignedInFrame>
  );
}
