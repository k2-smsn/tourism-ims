import { assignOrder, findOrder, finishTask, listOrders, skipTask } from '@/modules/orders';
import { addSupplier, type SupplierKind } from '@/modules/suppliers';
import type { Bookings } from './bookings';
import type { ExamplePerson, People } from './people';

const suppliers: { name: string; kind: SupplierKind; contact: string; phone: string }[] = [
  { name: 'Mangrove House', kind: 'rooms', contact: 'Dalisay Cruz', phone: '0900 555 0101' },
  { name: 'Three Island Boats', kind: 'activity', contact: 'Rico Tan', phone: '0900 555 0102' },
  { name: 'Airport Van Line', kind: 'transport', contact: 'Gemma Ortiz', phone: '0900 555 0103' },
  { name: 'Busuanga Beach Camp', kind: 'rooms', contact: 'Noli Abad', phone: '0900 555 0104' },
];

export async function addOrders(people: People, { bookingIds }: Bookings): Promise<void> {
  const { manager, planner, planner2 } = people as Record<string, ExamplePerson>;
  if (!manager || !planner || !planner2) throw new Error('An example person is missing.');
  const supplierIds: number[] = [];
  for (const supplier of suppliers) supplierIds.push(await addSupplier(planner, { ...supplier, email: '', note: '' }));

  const { orders } = await listOrders(manager, {});
  const orderOf = (key: string) => orders.find((order) => order.bookingId === bookingIds[key])?.id;
  const give = (key: string, person: ExamplePerson) => assignOrder(manager, { orderId: orderOf(key), accountId: person.accountId });
  await give('lia', planner);
  await give('marco', planner);

  // One trip is nearly ready, and the other one has only begun.
  const tasksOf = async (key: string) => (await findOrder(planner, orderOf(key)))?.tasks ?? [];
  for (const [index, task] of (await tasksOf('lia')).entries()) {
    if (task.kind === 'reservation') await finishTask(planner, { taskId: task.id, supplierId: supplierIds[index], reference: `IS-${2040 + index}` });
    else if (task.title === 'Send the packing list') await finishTask(planner, { taskId: task.id, supplierId: '', reference: '' });
  }
  const [first, second] = await tasksOf('marco');
  await finishTask(planner, { taskId: first?.id, supplierId: supplierIds[0], reference: 'IS-2051' });
  await skipTask(planner, { taskId: second?.id, reason: 'They bring their own boat' });
}
