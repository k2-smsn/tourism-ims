import { sql } from 'drizzle-orm';
import { bookForCustomer, bookTrip, confirmBooking } from '@/modules/bookings';
import { addService, addServiceTask, publishService, type ServiceKind } from '@/modules/catalog';
import { addCustomer } from '@/modules/customers';
import { addDeparture, assignGuide } from '@/modules/departures';
import { assignOrder } from '@/modules/orders';
import { checkProof, sendProof } from '@/modules/payment-proofs';
import { addSupplier } from '@/modules/suppliers';
import { addDays, today } from '@/platform/clock';
import { addPerson, one, rows, type TestPerson } from './world';

// Things to sell, made through the modules that own them.

let number = 0;
let planner: Promise<TestPerson> | undefined;
export const manager = () => (planner ??= addPerson('manager'));

export const comingDay = (days: number) => addDays(today(), days);

export const serviceDetails = (kind: ServiceKind = 'scheduled') => ({
  name: `Island days ${(number += 1)}`,
  place: 'Siargao',
  scene: 'beach',
  summary: 'Four slow days by the sea.',
  description: 'Boats in the morning.\nNothing in the afternoon.',
  days: '4',
  price: kind === 'on_request' ? '' : '10,000.00',
  downPaymentPercent: '30',
  documents: [] as string[],
});

export async function addTrip(kind: ServiceKind = 'scheduled', changes: Partial<ReturnType<typeof serviceDetails>> = {}): Promise<number> {
  const serviceId = await addService(await manager(), { ...serviceDetails(kind), kind, ...changes });
  await publishService(await manager(), { serviceId, published: 'yes' });
  return serviceId;
}

export async function addTour(options: { inDays?: number; seats?: number; guide?: TestPerson; days?: string; serviceId?: number } = {}): Promise<number> {
  const { inDays = 60, seats = 10, guide, days = '4' } = options;
  const serviceId = options.serviceId ?? (await addTrip('scheduled', { days }));
  const departureId = await addDeparture(await manager(), { serviceId, startsOn: comingDay(inDays), seats });
  if (guide) await assignGuide(await manager(), { departureId, guideId: guide.accountId });
  return departureId;
}

// The price that a page shows, in the form that comes back with a booking.
export const shownPrice = async (serviceId: unknown) => String((await one<{ price: string }>(sql`SELECT price FROM services WHERE id = ${serviceId}`)).price);

// BOOKINGS AND MONEY

export const PHOTO = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

export interface TestTrip {
  customer: TestPerson;
  bookingId: number;
  invoiceId: number;
  departureId: number;
}

// A pending booking for two people that costs PHP 20,000.00, with 30 percent down.
export async function addBooking(options: { customer?: TestPerson; departureId?: number; people?: number; inDays?: number } = {}): Promise<TestTrip> {
  const customer = options.customer ?? (await addPerson('customer'));
  const departureId = options.departureId ?? (await addTour({ inDays: options.inDays }));
  const { service_id: serviceId } = await one<{ service_id: string }>(sql`SELECT service_id FROM departures WHERE id = ${departureId}`);
  const bookingId = await bookTrip(customer, { serviceId, price: await shownPrice(serviceId), departureId, startsOn: '', people: options.people ?? 2, note: '' });
  const { invoice_id: invoiceId } = await one<{ invoice_id: string }>(sql`SELECT invoice_id FROM bookings WHERE id = ${bookingId}`);
  return { customer, bookingId, invoiceId: Number(invoiceId), departureId };
}

// A trip of somebody who has no account, booked by travel staff.
export async function addWalkIn(staff: TestPerson, documents: string[] = []): Promise<{ bookingId: number; invoiceId: number }> {
  const customerId = await addCustomer(staff, { name: 'Benito Luna', email: '', phone: '0900 555 0142', address: '', note: '' });
  const serviceId = await addTrip('any_date', { documents });
  const bookingId = await bookForCustomer(staff, { customerId, serviceId, price: await shownPrice(serviceId), departureId: '', startsOn: comingDay(60), people: '2', note: '' });
  const { invoice_id } = await one<{ invoice_id: string }>(sql`SELECT invoice_id FROM bookings WHERE id = ${bookingId}`);
  return { bookingId, invoiceId: Number(invoice_id) };
}

let payment = 0;
export async function sendPayment(trip: Pick<TestTrip, 'customer' | 'invoiceId'>, amount: string): Promise<number> {
  await sendProof(trip.customer, { invoiceId: trip.invoiceId, amount, reference: `REF ${(payment += 1)}`, file: PHOTO });
  return Number((await one<{ id: string }>(sql`SELECT max(id) AS id FROM payment_proofs WHERE invoice_id = ${trip.invoiceId}`)).id);
}

let checker: Promise<TestPerson> | undefined;
export const accountant = () => (checker ??= addPerson('accounting'));

export async function pay(trip: Pick<TestTrip, 'customer' | 'invoiceId'>, amount: string): Promise<void> {
  await checkProof(await accountant(), { proofId: await sendPayment(trip, amount), decision: 'verified', reason: '' });
}

export const statusOf = async (bookingId: number) =>
  (await one<{ status: string }>(sql`SELECT status FROM bookings WHERE id = ${bookingId}`)).status;

// ORDERS

let supplier = 0;
export async function addSupplierFor(staff: TestPerson): Promise<number> {
  return addSupplier(staff, { name: `Boats ${(supplier += 1)}`, kind: 'transport', contact: '', phone: '', email: '', note: '' });
}

export interface TestOrder extends TestTrip {
  orderId: number;
  // The first is a reservation, and the second is a preparation.
  taskIds: number[];
}

// A confirmed trip with one task of each kind, given to this person when there is one. It is fully paid, or trusted.
export async function addOrder(person?: TestPerson, options: { inDays?: number; trusted?: boolean } = {}): Promise<TestOrder> {
  const serviceId = await addTrip();
  await addServiceTask(await manager(), { serviceId, kind: 'reservation', title: 'Book the boat', daysBefore: 20 });
  await addServiceTask(await manager(), { serviceId, kind: 'preparation', title: 'Send the list', daysBefore: 5 });
  const trip = await addBooking({ departureId: await addTour({ serviceId, inDays: options.inDays }) });
  if (options.trusted) await confirmBooking(await addPerson('travel_staff'), { bookingId: trip.bookingId, reason: 'Pays on arrival' });
  else await pay(trip, '20,000');
  const { id } = await one<{ id: string }>(sql`SELECT id FROM service_orders WHERE booking_id = ${trip.bookingId}`);
  const found = await rows<{ id: string }>(sql`SELECT id FROM order_tasks WHERE order_id = ${id} ORDER BY id`);
  if (person) await assignOrder(await manager(), { orderId: id, accountId: person.accountId });
  return { ...trip, orderId: Number(id), taskIds: found.map((task) => Number(task.id)) };
}
