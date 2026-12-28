import type { Metadata } from 'next';
import { Link } from '@/ui/link';
import type { Actor } from '@/modules/access';
import { findOrder, listOrders, listPeopleForOrders, listSuppliersForOrders, type OrderWithBooking } from '@/modules/orders';
import { today } from '@/platform/clock';
import { plural, showDate, showDates, showShortDate } from '@/platform/words';
import { Field, SelectField, TextArea } from '@/ui/field';
import { Empty, Facts, Line, LineLink, Lines, Panel } from '@/ui/panel';
import { Sheet } from '@/ui/sheet';
import { Status } from '@/ui/status';
import { optionsOf, orderStates, taskNames, taskStates } from '../../_lib/labels';
import { idOf, pageNumber, valueOf, withQuery } from '../../_lib/query';
import { requirePageFor } from '../../_lib/session';
import { Choices, Pages } from '../../_parts/filters';
import { PageTitle, SignedInFrame } from '../../_parts/signed-in-frame';
import { SplitView } from '../../_parts/split-view';
import { linkLook } from '../../_parts/step-frame';
import {
  addTaskAction, assignOrderAction, completeOrderAction, finishTaskAction, holdOrderAction, reopenTaskAction, resumeOrderAction, skipTaskAction,
} from './actions';

export const metadata: Metadata = { title: 'Service orders' };

const path = '/staff/orders';
type Task = OrderWithBooking['tasks'][number];
type Options = { value: string; label: string }[];

export default async function OrdersPage({ searchParams }: PageProps<'/staff/orders'>) {
  const actor = await requirePageFor('orders.view');
  const query = await searchParams;
  const { orders, total, page, pages } = await listOrders(actor, { show: valueOf(query, 'show') || undefined, page: pageNumber(query) });
  const id = idOf(query);
  const chosen = id ? await findOrder(actor, id) : null;
  const assigns = actor.permissions.has('orders.assign');
  return (
    <SignedInFrame actor={actor}>
      <PageTitle>{assigns ? 'Service orders' : 'My orders'}</PageTitle>
      <SplitView
        back={withQuery(path, query, { id: '' })}
        empty="Choose an order to see its tasks."
        detail={chosen && <OrderDetail actor={actor} order={chosen} />}
        list={
          <>
            <Choices
              path={path}
              query={query}
              name="show"
              label="Show"
              options={[
                { value: '', label: 'Active' },
                ...(assigns ? [{ value: 'unassigned', label: 'Unassigned' }] : []),
                { value: 'on_hold', label: 'On hold' },
                { value: 'finished', label: 'Finished' },
              ]}
            />
            <Panel note={plural(total, 'order')}>
              {orders.length === 0 ? (
                <Empty title="Nothing here">{assigns ? 'An order opens when a trip is confirmed.' : 'The manager gives you an order when a trip is confirmed.'}</Empty>
              ) : (
                <Lines>
                  {orders.map((order) => (
                    <LineLink key={order.id} href={withQuery(path, query, { id: String(order.id) })} current={order.id === chosen?.id}>
                      <span className="flex items-center justify-between gap-3">
                        <span className="min-w-0">
                          <span className="block truncate font-semibold">{order.booking.service.name}</span>
                          <span className="block truncate text-[0.9375rem] text-soft">
                            {showShortDate(order.booking.startsOn)}, {order.booking.customer.name}
                          </span>
                        </span>
                        <Status tone={orderStates[order.state].tone}>{orderStates[order.state].label}</Status>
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

async function OrderDetail({ actor, order }: { actor: Actor; order: OrderWithBooking }) {
  const { booking, state } = order;
  const running = order.status === 'open' || order.status === 'on_hold';
  const mine = order.assignedTo === actor.accountId && actor.permissions.has('orders.work');
  const works = mine && order.status === 'open';
  const suppliers: Options = works ? (await listSuppliersForOrders(actor)).map(({ id, name }) => ({ value: String(id), label: name })) : [];
  const hidden = <input type="hidden" name="orderId" value={order.id} />;
  return (
    <div className="grid gap-8" key={`${order.id} ${order.status} ${order.assignedTo}`}>
      <div className="px-1">
        <Status tone={orderStates[state].tone}>{orderStates[state].label}</Status>
        <h2 className="mt-2 text-2xl">{booking.service.name}</h2>
        {order.holdReason && <p className="mt-1">{order.holdReason}</p>}
      </div>
      <Panel>
        <Facts
          facts={[
            {
              label: 'Trip',
              value: (
                <Link className={linkLook} href={`/staff/bookings?id=${booking.id}`}>
                  Booking {booking.id}
                </Link>
              ),
            },
            { label: 'Customer', value: booking.customer.name },
            { label: 'Dates', value: showDates(booking.startsOn, booking.endsOn) },
            { label: 'People', value: booking.people },
            { label: 'Works on it', value: order.person ?? 'Nobody yet' },
          ]}
        />
      </Panel>
      {running && (
        <div className="flex flex-wrap gap-3">
          {actor.permissions.has('orders.assign') && <AssignSheet actor={actor} order={order} />}
          {works && order.tasks.every(({ status }) => status !== 'to_do') && today() >= booking.endsOn && (
            <Sheet open="Complete" size="small" title="Complete this order?" intro="The trip is over, everything is paid and nothing is open. The booking is completed too." action={completeOrderAction} submit="Complete the order">
              {hidden}
            </Sheet>
          )}
          {works && (
            <Sheet open="Put on hold" look="quiet" size="small" title="Put this order on hold?" action={holdOrderAction} submit="Put on hold">
              {hidden}
              <Field name="reason" label="Reason" required maxLength={300} />
            </Sheet>
          )}
          {mine && order.status === 'on_hold' && (
            <Sheet open="Go on" size="small" title="Go on with this order?" action={resumeOrderAction} submit="Go on">
              {hidden}
            </Sheet>
          )}
        </div>
      )}
      <Panel
        title="Tasks"
        action={
          works && (
            <Sheet key={order.tasks.length} open="Add a task" look="quiet" size="small" title="Add a task" action={addTaskAction} submit="Add task">
              {hidden}
              <SelectField name="kind" label="Kind" options={optionsOf(taskNames)} required />
              <Field name="title" label="What has to be done?" required maxLength={120} />
              <Field name="dueOn" label="Last day for it" type="date" min={today()} max={booking.endsOn > today() ? booking.endsOn : today()} required />
            </Sheet>
          )
        }
      >
        {order.tasks.length === 0 ? (
          <Empty title="No tasks" />
        ) : (
          <Lines>
            {order.tasks.map((task) => (
              <TaskLine key={`${task.id} ${task.status}`} task={task} suppliers={suppliers} works={works} />
            ))}
          </Lines>
        )}
      </Panel>
    </div>
  );
}

async function AssignSheet({ actor, order }: { actor: Actor; order: OrderWithBooking }) {
  const people = (await listPeopleForOrders(actor)).filter(({ accountId }) => accountId !== order.assignedTo);
  return (
    <Sheet open={order.assignedTo ? 'Give to somebody else' : 'Assign'} look={order.assignedTo ? 'quiet' : 'main'} size="small" title="Who works on it?" intro="Only this person can change the order." action={assignOrderAction} submit="Assign the order">
      <input type="hidden" name="orderId" value={order.id} />
      <SelectField name="accountId" label="Travel staff" choose="Choose one" options={people.map(({ accountId, name }) => ({ value: String(accountId), label: name }))} required />
    </Sheet>
  );
}

function TaskLine({ task, suppliers, works }: { task: Task; suppliers: Options; works: boolean }) {
  const hidden = <input type="hidden" name="taskId" value={task.id} />;
  const late = task.status === 'to_do' && task.dueOn < today();
  return (
    <Line className="justify-between">
      <span className="min-w-0 flex-1 basis-56">
        <span className="block font-semibold">{task.title}</span>
        <span className="block text-[0.9375rem] text-soft">
          {task.status === 'to_do' && `${taskNames[task.kind]}, by ${showDate(task.dueOn)}`}
          {task.status === 'done' && (task.supplier ? `${task.supplier}, reference ${task.reference}` : taskNames[task.kind])}
          {task.status === 'skipped' && task.skipReason}
        </span>
      </span>
      {(late || task.status !== 'to_do' || !works) && <Status tone={late ? 'bad' : taskStates[task.status].tone}>{late ? 'Late' : taskStates[task.status].label}</Status>}
      {works && task.status === 'to_do' && (
        <span className="flex gap-2">
          <Sheet open="Done" size="small" title={`${task.title}: done?`} action={finishTaskAction} submit="It is done">
            {hidden}
            {task.kind === 'reservation' && (
              <>
                <SelectField name="supplierId" label="Supplier" choose={suppliers.length > 0 ? 'Choose one' : 'Add a supplier first'} options={suppliers} required />
                <Field name="reference" label="Their reference" hint="A number or a name that the supplier knows." autoComplete="off" required maxLength={100} />
              </>
            )}
          </Sheet>
          <Sheet open="Skip" look="quiet" size="small" title={`Skip “${task.title}”?`} action={skipTaskAction} submit="Skip it">
            {hidden}
            <TextArea name="reason" label="Why is it not needed?" required maxLength={300} rows={2} />
          </Sheet>
        </span>
      )}
      {works && task.status !== 'to_do' && (
        <Sheet open="Reopen" look="quiet" size="small" title={`Open “${task.title}” again?`} intro="What was entered for it is removed. It stays in the audit trail." action={reopenTaskAction} submit="Open it again">
          {hidden}
        </Sheet>
      )}
    </Line>
  );
}
