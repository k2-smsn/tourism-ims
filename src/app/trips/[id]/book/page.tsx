import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { findPublishedService } from '@/modules/catalog';
import { readSettings } from '@/modules/settings';
import { findShownTrip } from '@/modules/showcase';
import { showMoney } from '@/platform/money';
import { plural } from '@/platform/words';
import { Field, TextArea } from '@/ui/field';
import { Form, SubmitButton } from '@/ui/form';
import { signedIn } from '../../../_lib/session';
import { DayField } from '../../../_parts/day-field';
import { QuotationFields } from '../../../_parts/quotation-parts';
import { StepFrame } from '../../../_parts/step-frame';
import { askForQuotationAction, bookTripAction } from './actions';

export const metadata: Metadata = { title: 'Book a trip' };

export default async function BookPage({ params }: PageProps<'/trips/[id]/book'>) {
  const { id } = await params;
  const actor = await signedIn();
  if (!actor) {
    const trip = await findShownTrip(id);
    if (!trip) notFound();
    redirect(`/sign-in?trip=${trip.id}`);
  }
  if (!actor.permissions.has('trips.own')) notFound();
  const service = /^[1-9]\d{0,14}$/.test(id) ? await findPublishedService(id) : null;
  if (!service) notFound();
  if (service.price === null) {
    return (
      <StepFrame title={service.name} intro="Tell us what you have in mind. Travel staff answer with a plan and a price, and nothing is booked until you accept it.">
        <Form action={askForQuotationAction}>
          <input type="hidden" name="serviceId" value={service.id} />
          <QuotationFields days={service.days} />
          <SubmitButton>Ask for a price</SubmitButton>
        </Form>
      </StepFrame>
    );
  }
  const { holdHours } = await readSettings();
  return (
    <StepFrame
      title={service.name}
      intro={`${showMoney(service.price)} for each person, ${plural(service.days, 'day')}. You pay nothing now. The seats are kept for ${plural(holdHours, 'hour')}, and ${service.downPaymentPercent}% confirms the trip.`}
    >
      <Form action={bookTripAction}>
        <input type="hidden" name="serviceId" value={service.id} />
        <input type="hidden" name="price" value={service.price} />
        <DayField service={service} />
        <Field name="people" label="How many people?" inputMode="numeric" defaultValue="2" required maxLength={2} />
        <TextArea name="note" label="Anything we should know?" hint="Food, walking, a birthday. You can leave it empty." maxLength={1000} rows={3} />
        <SubmitButton>Keep these seats</SubmitButton>
      </Form>
    </StepFrame>
  );
}
