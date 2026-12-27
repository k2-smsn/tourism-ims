import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { addCharge } from '@/modules/billing';
import { cancelBooking, confirmBooking, moveBooking } from '@/modules/bookings';
import { assignGuide, completeDeparture } from '@/modules/departures';
import { closeAccount } from '@/modules/identity';
import * as orders from '@/modules/orders';
import {
  addTask, assignOrder, completeOrder, findOrder, finishTask, holdOrder, listOrders, listPeopleForOrders, listSuppliersForOrders,
  ordersOfBookings, reopenTask, resumeOrder, skipTask,
} from '@/modules/orders';
import { setSupplierOpen } from '@/modules/suppliers';
import { database } from '@/platform/database';
import { attackActions, fitsText, madeUpId } from '../support/attacks';
import { accountant, addBooking, addOrder, addSupplierFor, addTour, comingDay, manager, sendPayment, statusOf, type TestOrder } from '../support/shop';
import { addPerson, daysLater, one, outcomeOf, refusalOf, whileChanging, type TestPerson } from '../support/world';

let desk: Promise<TestPerson> | undefined;
const staff = () => (desk ??= addPerson('travel_staff'));
const tasksOf = async (bookingId: number) => (await ordersOfBookings(database(), [bookingId])).get(bookingId)?.tasks ?? [];
const stateOf = async (bookingId: number) => (await ordersOfBookings(database(), [bookingId])).get(bookingId)?.state;

// Finishes everything that has to be done before the trip.
async function finishAll(person: TestPerson, order: TestOrder): Promise<void> {
  await finishTask(person, { taskId: order.taskIds[0], supplierId: await addSupplierFor(person), reference: 'BOAT 7' });
  await skipTask(person, { taskId: order.taskIds[1], reason: 'They know the place' });
}

// The trip takes place, and its guide finishes the tour.
async function travelled(person: TestPerson, options: Parameters<typeof addOrder>[1] = {}): Promise<TestOrder> {
  const order = await addOrder(person, { inDays: 5, ...options });
  await finishAll(person, order);
  const guide = await addPerson('tour_guide');
  await assignGuide(await manager(), { departureId: order.departureId, guideId: guide.accountId });
  await daysLater(8, () => completeDeparture(guide, { departureId: order.departureId }));
  return order;
}

attackActions(
  'orders',
  orders,
  {
    listOrders: { run: listOrders, who: ['manager', 'travel_staff'], good: () => ({}), changes: [] },
    findOrder: {
      run: (actor, input: { orderId: unknown }) => findOrder(actor, input.orderId),
      who: ['manager', 'travel_staff'],
      good: async () => ({ orderId: (await addOrder(await staff())).orderId }),
      changes: [],
      accepts: { orderId: madeUpId },
    },
    listPeopleForOrders: { run: listPeopleForOrders, who: ['manager'], good: () => ({}), changes: [] },
    listSuppliersForOrders: { run: listSuppliersForOrders, who: ['travel_staff'], good: () => ({}), changes: [] },
    assignOrder: {
      run: assignOrder,
      who: ['manager'],
      good: async () => ({ orderId: (await addOrder()).orderId, accountId: (await staff()).accountId }),
      changes: ['notifications', 'service_orders'],
    },
    finishTask: {
      run: finishTask,
      who: ['travel_staff'],
      good: async (actor) => {
        const { taskIds } = await addOrder(actor as TestPerson);
        return { taskId: taskIds[0], supplierId: await addSupplierFor(await staff()), reference: 'BOAT 7' };
      },
      changes: ['order_tasks'],
      accepts: { reference: fitsText(100) },
    },
    skipTask: {
      run: skipTask,
      who: ['travel_staff'],
      good: async (actor) => ({ taskId: (await addOrder(actor as TestPerson)).taskIds[1], reason: 'Not needed' }),
      changes: ['order_tasks'],
      accepts: { reason: fitsText(300) },
    },
    reopenTask: {
      run: reopenTask,
      who: ['travel_staff'],
      good: async (actor) => {
        const { taskIds } = await addOrder(actor as TestPerson);
        await skipTask(actor, { taskId: taskIds[0], reason: 'Not needed' });
        return { taskId: taskIds[0] };
      },
      changes: ['order_tasks'],
    },
    addTask: {
      run: addTask,
      who: ['travel_staff'],
      good: async (actor) => ({ orderId: (await addOrder(actor as TestPerson)).orderId, kind: 'preparation', title: 'Buy hats', dueOn: comingDay(9) }),
      changes: ['order_tasks'],
      accepts: { title: fitsText(120) },
    },
    holdOrder: {
      run: holdOrder,
      who: ['travel_staff'],
      good: async (actor) => ({ orderId: (await addOrder(actor as TestPerson)).orderId, reason: 'The customer is thinking' }),
      changes: ['service_orders'],
      accepts: { reason: fitsText(300) },
    },
    resumeOrder: {
      run: resumeOrder,
      who: ['travel_staff'],
      good: async (actor) => {
        const { orderId } = await addOrder(actor as TestPerson);
        await holdOrder(actor, { orderId, reason: 'Thinking' });
        return { orderId };
      },
      changes: ['service_orders'],
    },
    completeOrder: {
      // The trip is over eight days from now.
      run: (actor, input: Parameters<typeof completeOrder>[1]) => daysLater(8, () => completeOrder(actor, input)),
      who: ['travel_staff'],
      good: async (actor) => ({ orderId: (await travelled(actor as TestPerson)).orderId }),
      changes: ['bookings', 'service_orders'],
    },
  },
  ['onBookingCancelled', 'onBookingConfirmed', 'onBookingMoved', 'onStaffLeavesRole', 'ordersOfBookings', 'waitingOrders'],
);

describe('an order', () => {
  it('opens when a booking is confirmed, with the standard tasks on their days', async () => {
    const { bookingId } = await addOrder();
    expect((await tasksOf(bookingId)).map(({ title, dueOn, status }) => [title, dueOn, status])).toEqual([
      ['Book the boat', comingDay(40), 'to_do'],
      ['Send the list', comingDay(55), 'to_do'],
    ]);
    const soon = await addOrder(undefined, { inDays: 10 });
    expect((await tasksOf(soon.bookingId)).map(({ dueOn }) => dueOn)).toEqual([comingDay(0), comingDay(5)]);
    const unpaid = await addBooking();
    expect(await stateOf(unpaid.bookingId)).toBeUndefined();
    const { changed } = await outcomeOf(async () => confirmBooking(await staff(), { bookingId: unpaid.bookingId, reason: 'Trusted' }));
    expect(changed).toEqual(['audit_entries', 'audit_tip', 'bookings', 'notifications', 'service_orders']);
  });

  it('says how far it is', async () => {
    const person = await staff();
    const order = await addOrder();
    const states = [await stateOf(order.bookingId)];
    const step = async (work: Promise<unknown>) => {
      await work;
      states.push(await stateOf(order.bookingId));
    };
    await step(assignOrder(await manager(), { orderId: order.orderId, accountId: person.accountId }));
    await step(skipTask(person, { taskId: order.taskIds[1], reason: 'Not needed' }));
    await step(holdOrder(person, { orderId: order.orderId, reason: 'Thinking' }));
    await step(resumeOrder(person, { orderId: order.orderId }));
    await step(cancelBooking(person, { bookingId: order.bookingId, by: 'agency', reason: 'Storm' }));
    expect(states).toEqual(['unassigned', 'assigned', 'in_progress', 'on_hold', 'in_progress', 'cancelled']);
  });

  it('is seen by the manager and the person who has it', async () => {
    const [mine, other] = [await addOrder(await staff()), await addOrder(await addPerson('travel_staff'))];
    const has = async (actor: TestPerson, orderId: number) => (await findOrder(actor, orderId)) !== null;
    expect([await has(await staff(), mine.orderId), await has(await staff(), other.orderId), await has(await manager(), other.orderId)]).toEqual([true, false, true]);
    const own = (await listOrders(await staff(), {})).orders;
    expect(own.length).toBeGreaterThan(0);
    expect(new Set(own.map(({ assignedTo }) => assignedTo))).toEqual(new Set([(await staff()).accountId]));
  });

  it('is changed only by the person who has it', async () => {
    const order = await addOrder(await addPerson('travel_staff'));
    const person = await staff();
    const { orderId, taskIds } = order;
    for (const work of [
      () => finishTask(person, { taskId: taskIds[1], supplierId: '', reference: '' }),
      () => skipTask(person, { taskId: taskIds[1], reason: 'No' }),
      () => reopenTask(person, { taskId: taskIds[1] }),
      () => addTask(person, { orderId, kind: 'preparation', title: 'Hats', dueOn: comingDay(3) }),
      () => holdOrder(person, { orderId, reason: 'No' }),
      () => resumeOrder(person, { orderId }),
      () => completeOrder(person, { orderId }),
    ]) {
      const { refusal, changed } = await outcomeOf(work);
      expect(refusal).toMatch(/not assigned to you/);
      expect(changed).toEqual([]);
    }
  });

  it('goes only to somebody who works on trips now, and can go to somebody else', async () => {
    const person = await addPerson('travel_staff');
    const { orderId } = await addOrder(person);
    for (const wrong of [await addPerson('accounting'), await addPerson('customer'), await addPerson('travel_staff', 'inactive'), await addPerson('travel_staff', 'invited')]) {
      expect(await refusalOf(async () => assignOrder(await manager(), { orderId, accountId: wrong.accountId }))).toMatch(/Choose somebody/);
    }
    expect(await refusalOf(async () => assignOrder(await manager(), { orderId, accountId: person.accountId }))).toMatch(/already has this order/);
    const people = await listPeopleForOrders(await manager());
    expect(people.some(({ accountId }) => accountId === person.accountId)).toBe(true);
    await holdOrder(person, { orderId, reason: 'I am leaving' });
    await assignOrder(await manager(), { orderId, accountId: (await staff()).accountId });
    expect(await refusalOf(() => resumeOrder(person, { orderId }))).toMatch(/not assigned to you/);
    await resumeOrder(await staff(), { orderId });
  });

  it('keeps its person from leaving until somebody else has it', async () => {
    const [admin, person] = [await addPerson('administrator'), await addPerson('travel_staff')];
    const { orderId } = await addOrder(person);
    expect(await refusalOf(() => closeAccount(admin, { accountId: person.accountId }))).toMatch(/still works on an order/);
    await assignOrder(await manager(), { orderId, accountId: (await staff()).accountId });
    await closeAccount(admin, { accountId: person.accountId });
  });

  it('moves its open tasks with the trip', async () => {
    const person = await staff();
    const order = await addOrder(person);
    await finishTask(person, { taskId: order.taskIds[0], supplierId: await addSupplierFor(person), reference: 'BOAT 7' });
    const { service_id } = await one<{ service_id: string }>(sql`SELECT service_id FROM bookings WHERE id = ${order.bookingId}`);
    const later = await addTour({ serviceId: Number(service_id), inDays: 90 });
    await moveBooking(person, { bookingId: order.bookingId, departureId: later, startsOn: '', fee: '' });
    expect((await tasksOf(order.bookingId)).map(({ dueOn }) => dueOn)).toEqual([comingDay(40), comingDay(85)]);
    const sooner = await addTour({ serviceId: Number(service_id), inDays: 2 });
    await moveBooking(person, { bookingId: order.bookingId, departureId: sooner, startsOn: '', fee: '' });
    expect((await tasksOf(order.bookingId)).map(({ dueOn }) => dueOn)).toEqual([comingDay(0), comingDay(40)]);
  });

  it('that is cancelled or on hold is not worked on', async () => {
    const person = await staff();
    const order = await addOrder(person);
    await holdOrder(person, { orderId: order.orderId, reason: 'Thinking' });
    expect(await refusalOf(() => holdOrder(person, { orderId: order.orderId, reason: 'Again' }))).toMatch(/on hold/);
    expect(await refusalOf(() => skipTask(person, { taskId: order.taskIds[1], reason: 'No' }))).toMatch(/on hold/);
    await resumeOrder(person, { orderId: order.orderId });
    expect(await refusalOf(() => resumeOrder(person, { orderId: order.orderId }))).toMatch(/not on hold/);
    await cancelBooking(person, { bookingId: order.bookingId, by: 'agency', reason: 'Storm' });
    expect(await refusalOf(() => skipTask(person, { taskId: order.taskIds[1], reason: 'No' }))).toMatch(/is cancelled/);
    expect(await refusalOf(async () => assignOrder(await manager(), { orderId: order.orderId, accountId: person.accountId }))).toMatch(/is cancelled/);
  });

  it('is listed by what it needs', async () => {
    const free = await addOrder();
    const person = await staff();
    const held = await addOrder(person);
    await holdOrder(person, { orderId: held.orderId, reason: 'Thinking' });
    const has = async (show: string | undefined, orderId: number) => {
      const { pages } = await listOrders(await manager(), { show });
      const all = await Promise.all(Array.from({ length: pages }, async (_, index) => listOrders(await manager(), { show, page: index + 1 })));
      return all.some((page) => page.orders.some(({ id }) => id === orderId));
    };
    expect([await has('unassigned', free.orderId), await has('unassigned', held.orderId)]).toEqual([true, false]);
    expect([await has('on_hold', held.orderId), await has('finished', held.orderId), await has('king', held.orderId)]).toEqual([true, false, false]);
    expect(await has(undefined, held.orderId)).toBe(true);
    await cancelBooking(person, { bookingId: held.bookingId, by: 'agency', reason: 'Storm' });
    expect([await has(undefined, held.orderId), await has('finished', held.orderId)]).toEqual([false, true]);
  });
});

describe('a task', () => {
  it('needs a supplier only when it is a reservation', async () => {
    const person = await staff();
    const { taskIds } = await addOrder(person);
    const supplierId = await addSupplierFor(person);
    expect(await refusalOf(() => finishTask(person, { taskId: taskIds[1], supplierId, reference: 'X' }))).toMatch(/Only a reservation/);
    expect(await refusalOf(() => finishTask(person, { taskId: taskIds[0], supplierId: '', reference: 'X' }))).toBe('Choose the supplier.');
    await finishTask(person, { taskId: taskIds[1], supplierId: '', reference: '' });
    await setSupplierOpen(person, { supplierId, open: 'no' });
    expect(await refusalOf(() => finishTask(person, { taskId: taskIds[0], supplierId, reference: 'X' }))).toMatch(/that is open/);
  });

  it('is finished once and can be opened again', async () => {
    const person = await staff();
    const { bookingId, taskIds } = await addOrder(person);
    const input = { taskId: taskIds[0], supplierId: await addSupplierFor(person), reference: 'BOAT 7' };
    expect(await refusalOf(() => reopenTask(person, { taskId: taskIds[0] }))).toMatch(/still open/);
    const both = await Promise.allSettled([finishTask(person, input), skipTask(person, { taskId: taskIds[0], reason: 'No' })]);
    expect(both.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
    expect(await refusalOf(() => finishTask(person, input))).toMatch(/not open any more/);
    await reopenTask(person, { taskId: taskIds[0] });
    expect((await tasksOf(bookingId))[0]).toMatchObject({ status: 'to_do', supplier: null, reference: null, skipReason: null });
    await finishTask(person, input);
    expect(await refusalOf(() => skipTask(person, { taskId: taskIds[0], reason: 'No' }))).toMatch(/not open any more/);
  });

  it('is added for a day before the trip ends', async () => {
    const person = await staff();
    const { orderId } = await addOrder(person, { inDays: 5 });
    const input = { orderId, kind: 'reservation', title: 'Book the dinner' };
    expect(await refusalOf(() => addTask(person, { ...input, dueOn: comingDay(9) }))).toMatch(/last day for it/);
    expect(await refusalOf(() => addTask(person, { ...input, dueOn: comingDay(-1) }))).toMatch(/last day for it/);
    await addTask(person, { ...input, dueOn: comingDay(8) });
  });
});

describe('completing an order', () => {
  it('is for the person who has it, and ends the booking', async () => {
    const person = await staff();
    const { orderId, bookingId } = await travelled(person);
    await daysLater(8, async () => {
      const both = await outcomeOf(() => Promise.allSettled([completeOrder(person, { orderId }), completeOrder(person, { orderId })]));
      expect(both.result?.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
      expect(both.changed).toEqual(['audit_entries', 'audit_tip', 'bookings', 'service_orders']);
    });
    expect([await statusOf(bookingId), await stateOf(bookingId)]).toEqual(['completed', 'completed']);
    expect(await refusalOf(() => cancelBooking(person, { bookingId, by: 'agency', reason: 'Late' }))).toMatch(/is completed/);
  });

  it('waits for the trip, the guide and every task', async () => {
    const person = await staff();
    const order = await addOrder(person, { inDays: 5 });
    const { orderId } = order;
    expect(await refusalOf(() => completeOrder(person, { orderId }))).toMatch(/still open: Book the boat/);
    await finishAll(person, order);
    expect(await refusalOf(() => completeOrder(person, { orderId }))).toMatch(/not over yet/);
    await daysLater(8, async () => {
      expect(await refusalOf(() => completeOrder(person, { orderId }))).toMatch(/guide has to finish/);
      await completeDeparture(await manager(), { departureId: order.departureId });
      await completeOrder(person, { orderId });
    });
  });

  it('waits for the money, in both directions', async () => {
    const person = await staff();
    const order = await travelled(person, { trusted: true });
    const { orderId } = order;
    await daysLater(8, async () => {
      expect(await refusalOf(() => completeOrder(person, { orderId }))).toMatch(/not fully paid/);
      await sendPayment(order, '20,000');
      expect(await refusalOf(() => completeOrder(person, { orderId }))).toMatch(/not fully paid/);
    });
    const paid = await travelled(person);
    await addCharge(await accountant(), { invoiceId: paid.invoiceId, kind: 'discount', label: 'Rain', amount: '1,000' });
    await daysLater(8, async () => {
      expect(await refusalOf(() => completeOrder(person, { orderId: paid.orderId }))).toMatch(/refund still has to be sent/);
    });
  });

  it('is decided with what is true after a change that is going on', async () => {
    const person = await staff();
    const { orderId } = await travelled(person);
    await daysLater(8, async () => {
      const refusal = await whileChanging(sql`UPDATE service_orders SET assigned_to = NULL WHERE id = ${orderId}`, () => completeOrder(person, { orderId }));
      expect(refusal).toMatch(/not assigned to you/);
    });
    const other = await addOrder(person);
    const refusal = await whileChanging(sql`UPDATE service_orders SET status = 'cancelled' WHERE id = ${other.orderId}`, () =>
      skipTask(person, { taskId: other.taskIds[0], reason: 'No' }),
    );
    expect(refusal).toMatch(/is cancelled/);
  });
});
