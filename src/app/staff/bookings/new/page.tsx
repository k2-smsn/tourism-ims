import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { findPublishedService, listPublishedServices } from '@/modules/catalog';
import { findCustomer } from '@/modules/customers';
import { showMoney } from '@/platform/money';
import { plural } from '@/platform/words';
import { Field, TextArea } from '@/ui/field';
import { Form, SubmitButton } from '@/ui/form';
import { Empty, LineLink, Lines, Panel } from '@/ui/panel';
import { idOf, withQuery } from '../../../_lib/query';
import { requirePageFor } from '../../../_lib/session';
import { DayField } from '../../../_parts/day-field';
import { QuotationFields } from '../../../_parts/quotation-parts';
import { PageTitle, SignedInFrame } from '../../../_parts/signed-in-frame';
import { askForCustomerAction } from '../../quotations/actions';
import { bookForCustomerAction } from '../actions';

export const metadata: Metadata = { title: 'Book for a customer' };

const path = '/staff/bookings/new';

// Starts with a customer, then a trip, and then the days. The address holds what was chosen, so going back works.
export default async function NewBookingPage({ searchParams }: PageProps<'/staff/bookings/new'>) {
  const actor = await requirePageFor('bookings.manage');
  const query = await searchParams;
  const customerId = idOf(query, 'customer');
  const customer = customerId && actor.permissions.has('customers.view') ? await findCustomer(actor, customerId) : null;
  if (!customer) notFound();
  const serviceId = idOf(query, 'service');
  const service = serviceId ? await findPublishedService(serviceId) : null;
  const ids = service && (
    <>
      <input type="hidden" name="customerId" value={customer.id} />
      <input type="hidden" name="serviceId" value={service.id} />
    </>
  );
  return (
    <SignedInFrame actor={actor}>
      <PageTitle intro={service ? `${service.name}, for ${customer.name}` : `For ${customer.name}. Choose a trip.`}>Book a trip</PageTitle>
      <div className="max-w-xl">
        {!service && <Services query={{ customer: String(customer.id) }} />}
        {service && service.price !== null && (
          <Form action={bookForCustomerAction}>
            {ids}
            <p className="text-lg">{showMoney(service.price)} for each person.</p>
            <input type="hidden" name="price" value={service.price} />
            <DayField service={service} />
            <Field name="people" label="How many people?" inputMode="numeric" defaultValue="2" required maxLength={2} />
            <TextArea name="note" label="Note" hint="The customer sees it too." maxLength={1000} rows={3} />
            <SubmitButton>Book the trip</SubmitButton>
          </Form>
        )}
        {service && service.price === null && (
          <Form action={askForCustomerAction}>
            {ids}
            <QuotationFields days={service.days} />
            <SubmitButton>Save the request</SubmitButton>
          </Form>
        )}
      </div>
    </SignedInFrame>
  );
}

async function Services({ query }: { query: Record<string, string> }) {
  const services = await listPublishedServices();
  return (
    <Panel>
      {services.length === 0 ? (
        <Empty title="No trips are published" />
      ) : (
        <Lines>
          {services.map((service) => (
            <LineLink key={service.id} href={withQuery(path, query, { service: String(service.id) })}>
              <span className="block font-semibold">{service.name}</span>
              <span className="block text-[0.9375rem] text-soft">
                {service.price === null ? 'Needs a quotation' : `${showMoney(service.price)} for each person`}, {plural(service.days, 'day')}
              </span>
            </LineLink>
          ))}
        </Lines>
      )}
    </Panel>
  );
}
