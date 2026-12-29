import type { Metadata } from 'next';
import { findCustomer, listCustomers, type Customer } from '@/modules/customers';
import { plural, showDay } from '@/platform/words';
import { ButtonLink } from '@/ui/button';
import { Field, TextArea } from '@/ui/field';
import { Empty, Facts, LineLink, Lines, Panel, PanelBody } from '@/ui/panel';
import { Sheet } from '@/ui/sheet';
import { idOf, pageNumber, valueOf, withQuery } from '../../_lib/query';
import { requirePageFor } from '../../_lib/session';
import { Pages, SearchBox } from '../../_parts/filters';
import { PageTitle, SignedInFrame } from '../../_parts/signed-in-frame';
import { SplitView } from '../../_parts/split-view';
import { VisitFields } from '../../_parts/visit-fields';
import { addAppointmentAction } from '../appointments/actions';
import { addCustomerAction, editCustomerAction } from './actions';

export const metadata: Metadata = { title: 'Customers' };

const path = '/staff/customers';

export default async function CustomersPage({ searchParams }: PageProps<'/staff/customers'>) {
  const actor = await requirePageFor('customers.view');
  const query = await searchParams;
  const { customers, total, page, pages } = await listCustomers(actor, { search: valueOf(query, 'search'), page: pageNumber(query) });
  const id = idOf(query);
  const chosen = id ? await findCustomer(actor, id) : null;
  const manages = actor.permissions.has('customers.manage');
  return (
    <SignedInFrame actor={actor}>
      <PageTitle
        action={
          manages && (
            <Sheet open="Add a customer" title="Add a customer" intro="For somebody without an account. When they sign up later with the same email, everything here becomes theirs." action={addCustomerAction} submit="Add customer">
              <CustomerFields />
            </Sheet>
          )
        }
      >
        Customers
      </PageTitle>
      <SplitView
        back={withQuery(path, query, { id: '' })}
        empty="Choose a customer to see their details."
        detail={chosen && <CustomerDetail customer={chosen} manages={manages} books={actor.permissions.has('bookings.manage')} receives={actor.permissions.has('appointments.manage')} />}
        list={
          <>
            <SearchBox path={path} query={query} label="Search name, email or phone" />
            <Panel note={plural(total, 'customer')}>
              {customers.length === 0 ? (
                <Empty title="No customers found" />
              ) : (
                <Lines>
                  {customers.map((customer) => (
                    <LineLink key={customer.id} href={withQuery(path, query, { id: String(customer.id) })} current={customer.id === chosen?.id}>
                      <span className="block truncate font-semibold">{customer.name}</span>
                      <span className="block truncate text-[0.9375rem] text-soft">{customer.email ?? customer.phone}</span>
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

function CustomerFields({ customer }: { customer?: Customer }) {
  return (
    <>
      <Field name="name" label="Name" autoComplete="off" defaultValue={customer?.name} required maxLength={80} />
      <Field
        name="email"
        label="Email"
        type="email"
        autoComplete="off"
        defaultValue={customer?.email ?? ''}
        readOnly={Boolean(customer?.accountId)}
        hint={customer?.accountId ? 'It belongs to their account, so it stays as it is.' : undefined}
        maxLength={150}
      />
      <Field name="phone" label="Phone" type="tel" autoComplete="off" defaultValue={customer?.phone ?? ''} maxLength={20} />
      <Field name="address" label="Address" autoComplete="off" defaultValue={customer?.address ?? ''} maxLength={200} />
      <TextArea name="note" label="Note for staff" hint="The customer does not see it." defaultValue={customer?.note ?? ''} maxLength={1000} />
    </>
  );
}

function CustomerDetail({ customer, manages, books, receives }: { customer: Customer; manages: boolean; books: boolean; receives: boolean }) {
  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3 px-1">
        <h2 className="text-2xl">{customer.name}</h2>
        {manages && (
          <Sheet key={customer.id} open="Edit" look="quiet" size="small" title={`Edit ${customer.name}`} action={editCustomerAction} submit="Save">
            <input type="hidden" name="customerId" value={customer.id} />
            <CustomerFields customer={customer} />
          </Sheet>
        )}
      </div>
      <Panel>
        <Facts
          facts={[
            { label: 'Email', value: customer.email ?? 'Not given' },
            { label: 'Phone', value: customer.phone ?? 'Not given' },
            { label: 'Address', value: customer.address ?? 'Not given' },
            { label: 'Account', value: customer.online ? 'Signs in online' : customer.accountId ? 'Closed, so travel staff act for them' : 'None yet' },
            { label: 'Customer since', value: showDay(customer.createdAt) },
          ]}
        />
      </Panel>
      {(books || receives) && (
        <div className="flex flex-wrap gap-3">
          {books && (
            <ButtonLink href={`/staff/bookings/new?customer=${customer.id}`} size="small">
              Book a trip for them
            </ButtonLink>
          )}
          {receives && (
            <Sheet key={customer.id} open="Plan a visit" look="quiet" size="small" title={`Plan a visit with ${customer.name}`} intro="You receive them, so it is confirmed at once." action={addAppointmentAction} submit="Plan visit">
              <input type="hidden" name="customerId" value={customer.id} />
              <VisitFields />
              <TextArea name="topic" label="What is it about?" required maxLength={500} rows={3} />
            </Sheet>
          )}
        </div>
      )}
      {customer.note && (
        <Panel title="Note for staff">
          <PanelBody>
            <p className="whitespace-pre-line">{customer.note}</p>
          </PanelBody>
        </Panel>
      )}
    </div>
  );
}
