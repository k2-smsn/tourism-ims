import type { Metadata } from 'next';
import { findService, listServices, type Service, type ServiceTask } from '@/modules/catalog';
import { showMoney } from '@/platform/money';
import { plural } from '@/platform/words';
import { CheckGroup } from '@/ui/checks';
import { Field, SelectField, TextArea } from '@/ui/field';
import { Empty, Facts, Line, LineLink, Lines, Panel, PanelBody } from '@/ui/panel';
import { Sheet } from '@/ui/sheet';
import { Status } from '@/ui/status';
import { documentNames, kindNames, optionsOf, sceneNames, taskNames } from '../../_lib/labels';
import { idOf, withQuery } from '../../_lib/query';
import { requirePageFor } from '../../_lib/session';
import { PageTitle, SignedInFrame } from '../../_parts/signed-in-frame';
import { SplitView } from '../../_parts/split-view';
import { addServiceAction, addServiceTaskAction, editServiceAction, publishServiceAction, removeServiceTaskAction } from './actions';

export const metadata: Metadata = { title: 'Services' };

const path = '/staff/services';

export default async function ServicesPage({ searchParams }: PageProps<'/staff/services'>) {
  const actor = await requirePageFor('catalog.view');
  const query = await searchParams;
  const services = await listServices(actor);
  const id = idOf(query);
  const chosen = id ? await findService(actor, id) : null;
  const manages = actor.permissions.has('catalog.manage');
  return (
    <SignedInFrame actor={actor}>
      <PageTitle
        intro="What customers can book. A new service stays hidden until you publish it."
        action={
          manages && (
            <Sheet open="Add a service" title="Add a service" action={addServiceAction} submit="Add service">
              <SelectField name="kind" label="How it is sold" options={optionsOf(kindNames)} choose="Choose one" hint="This cannot be changed later." required />
              <ServiceFields />
            </Sheet>
          )
        }
      >
        Services
      </PageTitle>
      <SplitView
        back={withQuery(path, query, { id: '' })}
        empty="Choose a service to see its details."
        detail={chosen && <ServiceDetail {...chosen} manages={manages} />}
        list={
          <Panel note={plural(services.length, 'service')}>
            {services.length === 0 ? (
              <Empty title="No services yet" />
            ) : (
              <Lines>
                {services.map((service) => (
                  <LineLink key={service.id} href={withQuery(path, query, { id: String(service.id) })} current={service.id === chosen?.service.id}>
                    <span className="flex items-center justify-between gap-3">
                      <span className="min-w-0">
                        <span className="block truncate font-semibold">{service.name}</span>
                        <span className="block truncate text-[0.9375rem] text-soft">{kindNames[service.kind]}</span>
                      </span>
                      {!service.published && <Status tone="over">Hidden</Status>}
                    </span>
                  </LineLink>
                ))}
              </Lines>
            )}
          </Panel>
        }
      />
    </SignedInFrame>
  );
}

const inPesos = (price: number | null) => (price === null ? '' : (price / 100).toFixed(2));

function ServiceFields({ service }: { service?: Service }) {
  return (
    <>
      <Field name="name" label="Name" defaultValue={service?.name} required maxLength={100} />
      <Field name="place" label="Place" defaultValue={service?.place} required maxLength={80} />
      <SelectField name="scene" label="Picture" options={optionsOf(sceneNames)} defaultValue={service?.scene ?? 'beach'} required />
      <Field name="summary" label="In one sentence" defaultValue={service?.summary} required maxLength={200} />
      <TextArea name="description" label="Description" rows={6} defaultValue={service?.description} required maxLength={4000} />
      <Field name="days" label="Days" inputMode="numeric" defaultValue={service?.days} required />
      {service?.kind !== 'on_request' && (
        <Field
          name="price"
          label="Price for one person, in pesos"
          inputMode="decimal"
          defaultValue={inPesos(service?.price ?? null)}
          hint={service ? undefined : 'Leave it empty for a service that is priced on request.'}
        />
      )}
      <Field name="downPaymentPercent" label="Down payment, in percent" inputMode="numeric" defaultValue={service?.downPaymentPercent ?? 30} required />
      <CheckGroup name="documents" label="Documents each traveler needs" options={optionsOf(documentNames)} chosen={service?.documents} />
    </>
  );
}

function ServiceDetail({ service, tasks, manages }: { service: Service; tasks: ServiceTask[]; manages: boolean }) {
  const hidden = <input type="hidden" name="serviceId" value={service.id} />;
  return (
    <div className="grid gap-6" key={service.id}>
      <div className="flex flex-wrap items-center gap-3 px-1">
        <h2 className="text-2xl">{service.name}</h2>
        {service.published ? <Status tone="good">Published</Status> : <Status tone="over">Hidden</Status>}
      </div>
      <Panel note="Trips that are already booked keep their price and days.">
        <Facts
          facts={[
            { label: 'Sold as', value: kindNames[service.kind] },
            { label: 'Place', value: service.place },
            { label: 'Days', value: service.days },
            { label: 'Price for one person', value: service.price === null ? 'In each quotation' : showMoney(service.price) },
            { label: 'Down payment', value: `${service.downPaymentPercent}%` },
            { label: 'Documents', value: service.documents.map((document) => documentNames[document]).join(', ') || 'None' },
          ]}
        />
      </Panel>
      {manages && (
        <div className="flex flex-wrap gap-3">
          <Sheet open="Edit" look="quiet" size="small" title={`Edit ${service.name}`} action={editServiceAction} submit="Save">
            {hidden}
            <ServiceFields service={service} />
          </Sheet>
          <Sheet
            open={service.published ? 'Hide' : 'Publish'}
            look="quiet"
            size="small"
            title={service.published ? `Hide ${service.name}?` : `Publish ${service.name}?`}
            intro={service.published ? 'Visitors no longer see it, and nobody can book it. Trips that are booked stay.' : 'Everybody can see it, and customers can book it.'}
            action={publishServiceAction}
            submit={service.published ? 'Hide it' : 'Publish it'}
          >
            {hidden}
            <input type="hidden" name="published" value={service.published ? 'no' : 'yes'} />
          </Sheet>
        </div>
      )}
      <Panel
        title="Standard tasks"
        note="Copied into the order of every new trip."
        action={
          manages && (
            <Sheet open="Add a task" look="quiet" size="small" title="Add a standard task" action={addServiceTaskAction} submit="Add task">
              {hidden}
              <Field name="title" label="What has to be done" required maxLength={120} />
              <SelectField name="kind" label="Kind" options={optionsOf(taskNames)} hint="A reservation is made with a supplier." required defaultValue="reservation" />
              <Field name="daysBefore" label="Days before travel" inputMode="numeric" required />
            </Sheet>
          )
        }
      >
        {tasks.length === 0 ? (
          <Empty title="No standard tasks" />
        ) : (
          <Lines>
            {tasks.map((task) => (
              <Line key={task.id} className="justify-between">
                <span className="min-w-0">
                  <span className="block font-semibold">{task.title}</span>
                  <span className="block text-[0.9375rem] text-soft">
                    {taskNames[task.kind]}, {plural(task.daysBefore, 'day')} before
                  </span>
                </span>
                {manages && (
                  <Sheet open="Remove" look="quiet" size="small" danger title="Remove this task?" intro="Orders that already have it keep it." action={removeServiceTaskAction} submit="Remove it">
                    <input type="hidden" name="taskId" value={task.id} />
                  </Sheet>
                )}
              </Line>
            ))}
          </Lines>
        )}
      </Panel>
      <Panel title="Description">
        <PanelBody>
          <p className="whitespace-pre-line">{service.description}</p>
        </PanelBody>
      </Panel>
    </div>
  );
}
