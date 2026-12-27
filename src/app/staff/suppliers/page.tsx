import type { Metadata } from 'next';
import { findSupplier, listSuppliers, type Supplier } from '@/modules/suppliers';
import { plural } from '@/platform/words';
import { Field, SelectField, TextArea } from '@/ui/field';
import { Empty, Facts, LineLink, Lines, Panel, PanelBody } from '@/ui/panel';
import { Sheet } from '@/ui/sheet';
import { Status } from '@/ui/status';
import { optionsOf, supplierNames } from '../../_lib/labels';
import { idOf, pageNumber, valueOf, withQuery } from '../../_lib/query';
import { requirePageFor } from '../../_lib/session';
import { Pages, SearchBox } from '../../_parts/filters';
import { PageTitle, SignedInFrame } from '../../_parts/signed-in-frame';
import { SplitView } from '../../_parts/split-view';
import { addSupplierAction, editSupplierAction, setSupplierOpenAction } from './actions';

export const metadata: Metadata = { title: 'Suppliers' };

const path = '/staff/suppliers';

export default async function SuppliersPage({ searchParams }: PageProps<'/staff/suppliers'>) {
  const actor = await requirePageFor('suppliers.view');
  const query = await searchParams;
  const { suppliers, total, page, pages } = await listSuppliers(actor, { search: valueOf(query, 'search'), page: pageNumber(query) });
  const id = idOf(query);
  const chosen = id ? await findSupplier(actor, id) : null;
  const manages = actor.permissions.has('suppliers.manage');
  return (
    <SignedInFrame actor={actor}>
      <PageTitle
        action={
          manages && (
            <Sheet open="Add a supplier" title="Add a supplier" action={addSupplierAction} submit="Add supplier">
              <SupplierFields />
            </Sheet>
          )
        }
      >
        Suppliers
      </PageTitle>
      <SplitView
        back={withQuery(path, query, { id: '' })}
        empty="Choose a supplier to see how to reach them."
        detail={chosen && <SupplierDetail supplier={chosen} manages={manages} />}
        list={
          <>
            <SearchBox path={path} query={query} label="Search name or contact" />
            <Panel note={plural(total, 'supplier')}>
              {suppliers.length === 0 ? (
                <Empty title="No suppliers found" />
              ) : (
                <Lines>
                  {suppliers.map((supplier) => (
                    <LineLink key={supplier.id} href={withQuery(path, query, { id: String(supplier.id) })} current={supplier.id === chosen?.id}>
                      <span className="flex items-center justify-between gap-3">
                        <span className="min-w-0">
                          <span className="block truncate font-semibold">{supplier.name}</span>
                          <span className="block truncate text-[0.9375rem] text-soft">{supplierNames[supplier.kind]}</span>
                        </span>
                        {!supplier.active && <Status tone="over">Closed</Status>}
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

function SupplierFields({ supplier }: { supplier?: Supplier }) {
  return (
    <>
      <Field name="name" label="Name" autoComplete="off" defaultValue={supplier?.name} required maxLength={120} />
      <SelectField name="kind" label="What they do" options={optionsOf(supplierNames)} defaultValue={supplier?.kind} required />
      <Field name="contact" label="Person to ask for" autoComplete="off" defaultValue={supplier?.contact ?? ''} maxLength={80} />
      <Field name="phone" label="Phone" type="tel" autoComplete="off" defaultValue={supplier?.phone ?? ''} maxLength={20} />
      <Field name="email" label="Email" type="email" autoComplete="off" defaultValue={supplier?.email ?? ''} maxLength={150} />
      <TextArea name="note" label="Note" defaultValue={supplier?.note ?? ''} maxLength={1000} rows={3} />
    </>
  );
}

function SupplierDetail({ supplier, manages }: { supplier: Supplier; manages: boolean }) {
  const hidden = <input type="hidden" name="supplierId" value={supplier.id} />;
  return (
    <div className="grid gap-6" key={`${supplier.id} ${supplier.active}`}>
      <div className="px-1">
        {!supplier.active && <Status tone="over">Closed</Status>}
        <h2 className="mt-1 text-2xl">{supplier.name}</h2>
      </div>
      {manages && (
        <div className="flex flex-wrap gap-3">
          <Sheet open="Edit" look="quiet" size="small" title={`Edit ${supplier.name}`} action={editSupplierAction} submit="Save">
            {hidden}
            <SupplierFields supplier={supplier} />
          </Sheet>
          {supplier.active ? (
            <Sheet open="Close" look="danger" size="small" danger title={`Close ${supplier.name}?`} intro="New reservations cannot use it. Old ones keep its name, and it can be opened again." action={setSupplierOpenAction} submit="Close it">
              {hidden}
              <input type="hidden" name="open" value="no" />
            </Sheet>
          ) : (
            <Sheet open="Open again" look="quiet" size="small" title={`Open ${supplier.name} again?`} intro="New reservations can use it from now on." action={setSupplierOpenAction} submit="Open it">
              {hidden}
              <input type="hidden" name="open" value="yes" />
            </Sheet>
          )}
        </div>
      )}
      <Panel>
        <Facts
          facts={[
            { label: 'What they do', value: supplierNames[supplier.kind] },
            { label: 'Person to ask for', value: supplier.contact ?? 'Not given' },
            { label: 'Phone', value: supplier.phone ?? 'Not given' },
            { label: 'Email', value: supplier.email ?? 'Not given' },
          ]}
        />
      </Panel>
      {supplier.note && (
        <Panel title="Note">
          <PanelBody>
            <p className="whitespace-pre-line">{supplier.note}</p>
          </PanelBody>
        </Panel>
      )}
    </div>
  );
}
