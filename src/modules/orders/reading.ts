import { and, asc, count, eq, inArray, isNull, sql, type SQL } from 'drizzle-orm';
import { requirePermission, type Actor } from '@/modules/access';
import { bookingsByIds, type BookingView } from '@/modules/bookings';
import { accountNames, staffMembers } from '@/modules/identity';
import { openSuppliers, suppliersByIds, type Supplier } from '@/modules/suppliers';
import { database, type Queries } from '@/platform/database';
import { readId } from '@/platform/input';
import { pageOf, type Pages } from '@/platform/lists';
import { orders, tasks, type Order, type OrderState, type Task } from './tables';

export interface OrderView extends Order {
  state: OrderState;
  // The name of the person who works on it.
  person: string | null;
  tasks: (Task & { supplier: string | null })[];
}

export type OrderWithBooking = OrderView & { booking: BookingView };

function stateOf(order: Order, own: Task[]): OrderState {
  if (order.status !== 'open') return order.status;
  if (!order.assignedTo) return 'unassigned';
  return own.some((task) => task.status !== 'to_do') ? 'in_progress' : 'assigned';
}

async function withTasks(from: Queries, rows: Order[]): Promise<OrderView[]> {
  if (rows.length === 0) return [];
  const all = await from.select().from(tasks).where(inArray(tasks.orderId, rows.map((row) => row.id))).orderBy(asc(tasks.dueOn), asc(tasks.id));
  const names = await accountNames(from, rows.map((row) => row.assignedTo));
  const suppliers = await suppliersByIds(from, all.map((task) => task.supplierId));
  const owned = Map.groupBy(all, (task) => task.orderId);
  return rows.map((row) => {
    const own = owned.get(row.id) ?? [];
    return {
      ...row,
      state: stateOf(row, own),
      person: names.get(row.assignedTo ?? 0) ?? null,
      tasks: own.map((task) => ({ ...task, supplier: suppliers.get(task.supplierId ?? 0)?.name ?? null })),
    };
  });
}

async function withBookings(from: Queries, rows: Order[]): Promise<OrderWithBooking[]> {
  const bookings = await bookingsByIds(from, rows.map((row) => row.bookingId));
  return (await withTasks(from, rows)).flatMap((order) => {
    const booking = bookings.get(order.bookingId);
    return booking ? [{ ...order, booking }] : [];
  });
}

// The manager sees every order. Everybody else sees the ones assigned to them.
const visibleTo = (actor: Actor) => (actor.permissions.has('orders.assign') ? undefined : eq(orders.assignedTo, actor.accountId));

export async function listOrders(actor: Actor, filter: { show?: string; page?: number }): Promise<Pages & { orders: OrderWithBooking[] }> {
  requirePermission(actor, 'orders.view');
  const from = database();
  const shown: Record<string, SQL | undefined> = {
    active: inArray(orders.status, ['open', 'on_hold']),
    unassigned: and(eq(orders.status, 'open'), isNull(orders.assignedTo)),
    on_hold: eq(orders.status, 'on_hold'),
    finished: inArray(orders.status, ['completed', 'cancelled']),
  };
  const show = filter.show ?? 'active';
  const where = and(visibleTo(actor), Object.hasOwn(shown, show) ? shown[show] : sql`false`);
  const [found] = await from.select({ total: count() }).from(orders).where(where);
  const { limit, offset, ...place } = pageOf(found?.total ?? 0, filter.page);
  // The order with the most urgent open task comes first.
  const nextDue = sql`(SELECT min(due_on) FROM order_tasks WHERE order_id = ${orders.id} AND status = 'to_do') ASC NULLS LAST`;
  const rows = await from.select().from(orders).where(where).orderBy(nextDue, asc(orders.id)).limit(limit).offset(offset);
  return { ...place, orders: await withBookings(from, rows) };
}

export async function findOrder(actor: Actor, orderId: unknown): Promise<OrderWithBooking | null> {
  requirePermission(actor, 'orders.view');
  const rows = await database().select().from(orders).where(and(eq(orders.id, readId(orderId, 'an order')), visibleTo(actor)));
  return (await withBookings(database(), rows))[0] ?? null;
}

export async function listPeopleForOrders(actor: Actor): Promise<{ accountId: number; name: string }[]> {
  requirePermission(actor, 'orders.assign');
  return (await staffMembers(database(), ['travel_staff'])).filter(({ status }) => status === 'active');
}

export async function listSuppliersForOrders(actor: Actor): Promise<Supplier[]> {
  requirePermission(actor, 'orders.work');
  return openSuppliers(database());
}

// WHAT OTHER MODULES MAY ASK

export async function ordersOfBookings(from: Queries, bookingIds: number[]): Promise<Map<number, OrderView>> {
  if (bookingIds.length === 0) return new Map();
  const views = await withTasks(from, await from.select().from(orders).where(inArray(orders.bookingId, bookingIds)));
  return new Map(views.map((view) => [view.bookingId, view]));
}

// Orders that nobody works on yet.
export async function waitingOrders(from: Queries): Promise<number> {
  const [found] = await from.select({ total: count() }).from(orders).where(and(eq(orders.status, 'open'), isNull(orders.assignedTo)));
  return found?.total ?? 0;
}
