import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { findPublishedService } from '@/modules/catalog';
import { readSettings } from '@/modules/settings';
import { showMoney } from '@/platform/money';
import { plural } from '@/platform/words';
import { Field, TextArea } from '@/ui/field';
import { Form, SubmitButton } from '@/ui/form';
import { signedIn } from '../../../_lib/session';
import { DayField } from '../../../_parts/day-field';
import { StepFrame } from '../../../_parts/step-frame';
import { bookTripAction } from './actions';

export const metadata: Metadata = { title: 'Book a trip' };

export default async function BookPage({ params }: PageProps<'/trips/[id]/book'>) {
  const { id } = await params;
  const service = /^[1-9]\d{0,14}$/.test(id) ? await findPublishedService(id) : null;
  if (!service || service.price === null) notFound();
  const actor = await signedIn();
  if (!actor) redirect(`/sign-in?trip=${service.id}`);
  if (!actor.permissions.has('trips.own')) notFound();
  const { holdHours } = await readSettings();
  return (
    <StepFrame
      title={service.name}
      intro={`${showMoney(service.price)} for each person, ${plural(service.days, 'day')}. You pay nothing now. The seats are kept for ${plural(holdHours, 'hour')}, and ${service.downPaymentPercent}% confirms the trip.`}
    >
      <Form action={bookTripAction}>
        <input type="hidden" name="serviceId" value={service.id} />
        <DayField service={service} />
        <Field name="people" label="How many people?" inputMode="numeric" defaultValue="2" required maxLength={2} />
        <TextArea name="note" label="Anything we should know?" hint="Food, walking, a birthday. You can leave it empty." maxLength={1000} rows={3} />
        <SubmitButton>Keep these seats</SubmitButton>
      </Form>
    </StepFrame>
  );
}
