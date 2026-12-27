import { and, eq } from 'drizzle-orm';
import { requirePermission, type Actor } from '@/modules/access';
import { record } from '@/modules/audit';
import { balanceOf } from '@/modules/billing';
import { bookingsByIds, lockBooking } from '@/modules/bookings';
import { TASK_KINDS } from '@/modules/catalog';
import { departuresByIds } from '@/modules/departures';
import { announce } from '@/modules/events';
import { lockStaffMember } from '@/modules/identity';
import { openSupplier } from '@/modules/suppliers';
import { today } from '@/platform/clock';
import { change, type Change } from '@/platform/database';
import { optional, readChoice, readDay, readId, readText } from '@/platform/input';
import { Refusal } from '@/platform/refusal';
import { orders, tasks, type Order, type Task } from './tables';

const nameOf = async (tx: Change, order: Pick<Order, 'id' | 'bookingId'>) =>
  `Order ${order.id}, ${(await bookingsByIds(tx, [order.bookingId])).get(order.bookingId)?.service.name}`;

async function lockOrder(tx: Change, id: number): Promise<Order> {
  const [order] = await tx.select().from(orders).where(eq(orders.id, id)).for('update');
  if (!order) throw new Refusal('That order does not exist.');
  if (order.status === 'completed' || order.status === 'cancelled') throw new Refusal(`This order is ${order.status}.`);
  return order;
}

// WHAT THE MANAGER DOES

export async function assignOrder(actor: Actor, input: { orderId: unknown; accountId: unknown }): Promise<void> {
  requirePermission(actor, 'orders.assign');
  const id = readId(input.orderId, 'an order');
  const accountId = readId(input.accountId, 'a person');
  await change(async (tx) => {
    const member = await lockStaffMember(tx, accountId, 'travel_staff');
    const order = await lockOrder(tx, id);
    if (order.assignedTo === accountId) throw new Refusal(`${member.name} already has this order.`, 'accountId');
    await tx.update(orders).set({ assignedTo: accountId }).where(eq(orders.id, id));
    record(tx, actor, {
      action: 'Assign order',
      subject: 'Orders',
      subjectId: id,
      summary: `${await nameOf(tx, order)}: ${member.name}`,
      before: { assignedTo: order.assignedTo },
      after: { assignedTo: accountId },
    });
    await announce(tx, actor, 'order assigned', { orderId: id, bookingId: order.bookingId, accountId });
  });
}

// WHAT THE ASSIGNED PERSON DOES
// Nobody else changes an order, also not the manager who assigned it.

async function lockOwn(tx: Change, actor: Actor, id: number, status: Order['status'] = 'open'): Promise<Order> {
  const order = await lockOrder(tx, id);
  if (order.assignedTo !== actor.accountId) throw new Refusal('This order is not assigned to you.');
  if (order.status !== status) throw new Refusal(order.status === 'on_hold' ? 'This order is on hold. Go on with it first.' : 'This order is not on hold.');
  return order;
}

async function lockOwnTask(tx: Change, actor: Actor, id: number): Promise<{ order: Order; task: Task }> {
  const [found] = await tx.select().from(tasks).where(eq(tasks.id, id));
  if (!found) throw new Refusal('That task does not exist.');
  const order = await lockOwn(tx, actor, found.orderId);
  const [task] = await tx.select().from(tasks).where(eq(tasks.id, id));
  return { order, task: task ?? found };
}

type Outcome = Pick<Task, 'status' | 'supplierId' | 'reference' | 'skipReason'>;
const TO_DO: Outcome = { status: 'to_do', supplierId: null, reference: null, skipReason: null };

async function setTask(tx: Change, actor: Actor, { order, task }: { order: Order; task: Task }, action: string, outcome: Outcome): Promise<void> {
  await tx.update(tasks).set(outcome).where(eq(tasks.id, task.id));
  record(tx, actor, {
    action,
    subject: 'Orders',
    subjectId: order.id,
    summary: `${await nameOf(tx, order)}: ${task.title}`,
    before: { status: task.status },
    after: outcome,
  });
}

// A reservation is done when a supplier confirmed it, so it needs their name and reference. Other tasks have neither.
export async function finishTask(actor: Actor, input: { taskId: unknown; supplierId: unknown; reference: unknown }): Promise<void> {
  requirePermission(actor, 'orders.work');
  const id = readId(input.taskId, 'a task');
  const supplierId = optional(input.supplierId, (value) => readId(value, 'a supplier'));
  const reference = optional(input.reference, (value) => readText(value, 'reference', 'reference', 100));
  await change(async (tx) => {
    const found = await lockOwnTask(tx, actor, id);
    if (found.task.status !== 'to_do') throw new Refusal('This task is not open any more.');
    if (found.task.kind === 'reservation') {
      if (!supplierId) throw new Refusal('Choose the supplier.', 'supplierId');
      if (!reference) throw new Refusal('Enter the reference of the supplier.', 'reference');
      await openSupplier(tx, supplierId);
    } else if (supplierId || reference) {
      throw new Refusal('Only a reservation has a supplier.');
    }
    await setTask(tx, actor, found, 'Finish task', { status: 'done', supplierId, reference, skipReason: null });
  });
}

export async function skipTask(actor: Actor, input: { taskId: unknown; reason: unknown }): Promise<void> {
  requirePermission(actor, 'orders.work');
  const id = readId(input.taskId, 'a task');
  const skipReason = readText(input.reason, 'reason', 'reason', 300);
  await change(async (tx) => {
    const found = await lockOwnTask(tx, actor, id);
    if (found.task.status !== 'to_do') throw new Refusal('This task is not open any more.');
    await setTask(tx, actor, found, 'Skip task', { ...TO_DO, status: 'skipped', skipReason });
  });
}

export async function reopenTask(actor: Actor, input: { taskId: unknown }): Promise<void> {
  requirePermission(actor, 'orders.work');
  const id = readId(input.taskId, 'a task');
  await change(async (tx) => {
    const found = await lockOwnTask(tx, actor, id);
    if (found.task.status === 'to_do') throw new Refusal('This task is still open.');
    await setTask(tx, actor, found, 'Reopen task', TO_DO);
  });
}

export async function addTask(actor: Actor, input: { orderId: unknown; kind: unknown; title: unknown; dueOn: unknown }): Promise<void> {
  requirePermission(actor, 'orders.work');
  const id = readId(input.orderId, 'an order');
  const kind = readChoice(input.kind, TASK_KINDS, 'kind', 'kind');
  const title = readText(input.title, 'title', 'title', 120);
  await change(async (tx) => {
    const order = await lockOwn(tx, actor, id);
    const booking = (await bookingsByIds(tx, [order.bookingId])).get(order.bookingId);
    // A task is due before the trip ends, and today at the earliest.
    const lastDay = booking && booking.endsOn > today() ? booking.endsOn : today();
    const dueOn = readDay(input.dueOn, 'dueOn', 'last day for it', today(), lastDay);
    await tx.insert(tasks).values({ orderId: id, kind, title, dueOn });
    record(tx, actor, { action: 'Add task', subject: 'Orders', subjectId: id, summary: `${await nameOf(tx, order)}: ${title}` });
  });
}

export async function holdOrder(actor: Actor, input: { orderId: unknown; reason: unknown }): Promise<void> {
  requirePermission(actor, 'orders.work');
  const id = readId(input.orderId, 'an order');
  const holdReason = readText(input.reason, 'reason', 'reason', 300);
  await change(async (tx) => {
    const order = await lockOwn(tx, actor, id);
    await tx.update(orders).set({ status: 'on_hold', holdReason }).where(eq(orders.id, id));
    record(tx, actor, { action: 'Hold order', subject: 'Orders', subjectId: id, summary: `${await nameOf(tx, order)}: ${holdReason}` });
  });
}

export async function resumeOrder(actor: Actor, input: { orderId: unknown }): Promise<void> {
  requirePermission(actor, 'orders.work');
  const id = readId(input.orderId, 'an order');
  await change(async (tx) => {
    const order = await lockOwn(tx, actor, id, 'on_hold');
    await tx.update(orders).set({ status: 'open', holdReason: null }).where(eq(orders.id, id));
    record(tx, actor, { action: 'Go on with order', subject: 'Orders', subjectId: id, summary: await nameOf(tx, order) });
  });
}

// The end of a trip. The booking is held before the order, in the same order as when the booking changes.
export async function completeOrder(actor: Actor, input: { orderId: unknown }): Promise<void> {
  requirePermission(actor, 'orders.work');
  const id = readId(input.orderId, 'an order');
  await change(async (tx) => {
    const [found] = await tx.select().from(orders).where(eq(orders.id, id));
    if (!found) throw new Refusal('That order does not exist.');
    const booking = await lockBooking(tx, found.bookingId);
    const order = await lockOwn(tx, actor, id);
    const [open] = await tx.select().from(tasks).where(and(eq(tasks.orderId, id), eq(tasks.status, 'to_do'))).limit(1);
    if (open) throw new Refusal(`A task is still open: ${open.title}.`);
    if (today() < booking.endsOn) throw new Refusal('The trip is not over yet.');
    if (booking.departureId) {
      const departure = (await departuresByIds(tx, [booking.departureId])).get(booking.departureId);
      if (departure?.status !== 'completed') throw new Refusal('The guide has to finish the tour first.');
    }
    const { owed, waiting, refunding } = await balanceOf(tx, booking.invoiceId);
    if (owed > 0 || waiting > 0) throw new Refusal('The invoice is not fully paid yet.');
    if (refunding > 0) throw new Refusal('A refund still has to be sent.');
    await tx.update(orders).set({ status: 'completed' }).where(eq(orders.id, id));
    record(tx, actor, { action: 'Complete order', subject: 'Orders', subjectId: id, summary: await nameOf(tx, order) });
    await announce(tx, actor, 'order completed', { orderId: id, bookingId: booking.id });
  });
}
