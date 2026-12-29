import { sql } from 'drizzle-orm';
import { expect, it } from 'vitest';
import { listInvoices } from '@/modules/billing';
import { listBookings } from '@/modules/bookings';
import { askForQuotation, listQuotations } from '@/modules/quotations';
import { addBooking, addTrip, comingDay } from '../support/shop';
import { addPerson, rows } from '../support/world';

// PostgreSQL takes 65,535 values in one question, so asking with the number of each customer would fail here.
const MANY = 70_000;

it('a search by name works among many customers who fit', async () => {
  const [trip, stranger] = [await addBooking(), await addBooking()];
  const wish = { serviceId: await addTrip('on_request'), startsOn: comingDay(40), days: '3', people: '4', wishes: 'Calm' };
  const quotationId = await askForQuotation(trip.customer, wish);
  await askForQuotation(stranger.customer, wish);
  await rows(sql`UPDATE customers SET name = 'Ana Cruz' WHERE id = ${trip.customer.customerId}`);
  await rows(sql`INSERT INTO customers (name, phone) SELECT 'Ana ' || n, '0900' || n FROM generate_series(1, ${MANY}::int) n`);
  await rows(sql`ANALYZE`);

  const manager = await addPerson('manager');
  const start = performance.now();
  expect((await listBookings(manager, { search: 'ana' })).bookings.map(({ id }) => id)).toEqual([trip.bookingId]);
  expect((await listInvoices(manager, { search: 'ana' })).invoices.map(({ id }) => id)).toEqual([trip.invoiceId]);
  expect((await listQuotations(manager, { search: 'ana' })).quotations.map(({ id }) => id)).toEqual([quotationId]);
  expect(performance.now() - start).toBeLessThan(5_000);
});
