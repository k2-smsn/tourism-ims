import type { Page } from '@playwright/test';
import type { Role } from '../../src/modules/access/roles';
import { addPerson, expect, forgetShowcase, hold, PASSWORD, query, replay, signInAs, test } from './world';

const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const receipt = {
  name: 'receipt.png',
  mimeType: 'image/png',
  buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==', 'base64'),
};

async function addTrip(seats = 8): Promise<{ id: number; name: string; departureId: number }> {
  const name = `Harbour days ${crypto.randomUUID().slice(0, 6)}`;
  const [service] = await query<{ id: string }>(
    `INSERT INTO services (name, kind, place, scene, summary, description, days, price, down_payment_percent, published)
     VALUES ($1, 'scheduled', 'Cebu', 'sea', 'Boats', 'Boats and more boats', 3, 1000000, 30, true) RETURNING id`,
    [name],
  );
  const [departure] = await query<{ id: string }>('INSERT INTO departures (service_id, starts_on, ends_on, seats) VALUES ($1, $2, $3, $4) RETURNING id', [
    service?.id, inDays(60), inDays(62), seats,
  ]);
  await forgetShowcase();
  return { id: Number(service?.id), name, departureId: Number(departure?.id) };
}

async function book(page: Page, tripId: number): Promise<number> {
  await page.goto(`/trips/${tripId}/book`);
  await page.getByLabel('Departure').selectOption({ index: 1 });
  await page.getByRole('button', { name: 'Keep these seats' }).click();
  await expect(page.getByText('Your seats are kept until')).toBeVisible();
  return Number(new URL(page.url()).pathname.split('/').pop());
}

async function sendReceipt(page: Page, reference: string): Promise<void> {
  await page.getByRole('button', { name: 'Send a payment' }).click();
  await page.getByLabel('Reference number').fill(reference);
  await page.getByLabel('Photo or PDF of the receipt').setInputFiles(receipt);
  await page.getByRole('button', { name: 'Send the receipt' }).click();
}

test('a visitor picks a trip, signs in, books, pays and travels @phone', async ({ page, context }) => {
  const trip = await addTrip();
  const person = await addPerson('customer', 'Lena Ortiz');
  await page.goto(`/trips/${trip.id}`);
  await page.getByRole('link', { name: 'Book this trip' }).click();
  await page.getByLabel('Email').fill(person.email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  // The visitor lands on the trip and not on the start page.
  await expect(page).toHaveURL(new RegExp(`/trips/${trip.id}/book$`));
  const bookingId = await book(page, trip.id);

  // The first payment is filled in already: 30 percent of PHP 20,000.00.
  await page.getByRole('button', { name: 'Send a payment' }).click();
  await expect(page.getByLabel('Amount in pesos')).toHaveValue('6000.00');
  await page.getByLabel('Reference number').fill('GC 1001');
  await page.getByLabel('Photo or PDF of the receipt').setInputFiles({ ...receipt, buffer: Buffer.from('not a picture') });
  await page.getByRole('button', { name: 'Send the receipt' }).click();
  await expect(page.getByLabel('Photo or PDF of the receipt')).toBeFocused();
  await expect(page.getByLabel('Reference number')).toHaveValue('GC 1001');
  await page.getByLabel('Photo or PDF of the receipt').setInputFiles(receipt);
  await page.getByRole('button', { name: 'Send the receipt' }).click();
  await expect(page.getByText('We compare your payment with the bank')).toBeVisible();

  await signInAs(context, 'accounting');
  await page.goto('/staff/payments');
  await page.getByRole('listitem').filter({ hasText: 'GC 1001' }).filter({ hasText: 'Lena Ortiz' }).first().getByRole('button', { name: 'Check' }).click();
  await page.getByRole('dialog').getByLabel('Answer').selectOption('verified');
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect(async () => {
    expect(await query('SELECT status FROM bookings WHERE id = $1', [bookingId])).toEqual([{ status: 'confirmed' }]);
  }).toPass({ timeout: 5000 });

  await signInAs(context, 'travel_staff');
  await page.goto(`/staff/bookings?id=${bookingId}`);
  await expect(page.getByText('PHP 14,000.00, by')).toBeVisible();
});

test('a receipt opens only for its customer and the people who check it', async ({ page, context, browser }) => {
  const trip = await addTrip();
  const customer = await signInAs(context, 'customer');
  const bookingId = await book(page, trip.id);
  await sendReceipt(page, 'GC 2002');
  const link = page.getByRole('link', { name: 'Receipt' });
  await expect(link).toBeVisible();
  const path = (await link.getAttribute('href')) ?? '';

  const own = await page.request.get(path);
  expect(own.status()).toBe(200);
  expect(own.headers()).toMatchObject({ 'content-type': 'image/png', 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' });
  expect(own.headers()['content-security-policy']).toContain('sandbox');
  expect(await own.body()).toEqual(receipt.buffer);

  const statuses: Record<string, number> = {};
  for (const role of ['customer', 'travel_staff', 'tour_guide', 'administrator', 'accounting', 'manager'] as Role[]) {
    const other = await browser.newContext({ baseURL: new URL(page.url()).origin });
    await signInAs(other, role);
    statuses[role] = (await other.request.get(path)).status();
    if (role === 'customer') statuses.trip = (await other.request.get(`/my-trips/${bookingId}`)).status();
    await other.close();
  }
  await context.clearCookies();
  statuses.nobody = (await page.request.get(path)).status();
  for (const id of ['0', 'abc', '999999', '..%2f..%2f.env']) statuses[id] = (await page.request.get(`/files/payments/${id}`)).status();
  expect(statuses).toEqual({
    customer: 404, trip: 404, travel_staff: 404, tour_guide: 404, administrator: 404, accounting: 200, manager: 200, nobody: 404,
    '0': 404, abc: 404, '999999': 404, '..%2f..%2f.env': 404,
  });

  // Travel staff act for somebody whose account is closed, so they see the receipt and what the link leads to.
  await signInAs(context, 'travel_staff');
  const shown = page.getByRole('link', { name: 'Receipt' });
  await page.goto(`/staff/bookings?id=${bookingId}`);
  await expect(page.getByRole('heading', { name: 'Money' })).toBeVisible();
  await expect(shown).toBeHidden();
  await query("UPDATE accounts SET status = 'inactive' WHERE id = $1", [customer.id]);
  await page.reload();
  await expect(shown).toHaveAttribute('href', path);
  expect((await page.request.get(path)).status()).toBe(200);
});

test('a request to cancel is answered, and the refund is sent', async ({ page, context }) => {
  const trip = await addTrip();
  const customer = await signInAs(context, 'customer', 'Vito Abad');
  const bookingId = await book(page, trip.id);
  await query(
    `INSERT INTO payments (invoice_id, source, reference, amount, status, settled_at)
     SELECT invoice_id, 'proof', $2, 600000, 'settled', now() FROM bookings WHERE id = $1`,
    [bookingId, crypto.randomUUID()],
  );
  await query("UPDATE bookings SET status = 'confirmed' WHERE id = $1", [bookingId]);
  await page.reload();
  await page.getByRole('button', { name: 'Cancel the trip' }).click();
  await page.getByRole('dialog').getByLabel('Why?').fill('We have a baby coming');
  await page.getByRole('dialog').getByRole('button', { name: 'Send request' }).click();
  await expect(page.getByText('Waiting for an answer')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cancel the trip' })).toBeHidden();

  await signInAs(context, 'travel_staff');
  await page.goto(`/staff/bookings?status=requests&id=${bookingId}`);
  await page.getByRole('button', { name: 'Answer' }).click();
  await page.getByRole('dialog').getByLabel('Answer', { exact: true }).selectOption('approved');
  await page.getByRole('dialog').getByRole('button', { name: 'Send answer' }).click();
  await expect(page.getByText('Cancelled because')).toBeVisible();

  await signInAs(context, 'accounting');
  await page.goto(`/staff/invoices?show=refunds&search=${encodeURIComponent(customer.name)}`);
  await page.getByRole('link', { name: 'Vito Abad' }).first().click();
  await page.getByRole('button', { name: 'Mark as sent' }).click();
  await page.getByLabel('Reference number of the transfer').fill('OUT 77');
  const request = await hold(page, () => page.getByRole('button', { name: 'It was sent' }).click());
  const states = () => query('SELECT r.status FROM refunds r JOIN bookings b USING (invoice_id) WHERE b.id = $1', [bookingId]);
  for (const role of ['customer', 'travel_staff', 'manager', 'tour_guide', 'administrator'] as Role[]) {
    await signInAs(context, role);
    await replay(page, request);
    expect(await states(), role).toEqual([{ status: 'pending' }]);
  }
  await signInAs(context, 'accounting');
  await replay(page, request);
  expect(await states()).toEqual([{ status: 'released' }]);
});

test('the last seat goes to one of two visitors', async ({ page, context, browser }) => {
  const trip = await addTrip(2);
  await signInAs(context, 'customer');
  const other = await browser.newContext({ baseURL: 'http://localhost:3100' });
  await signInAs(other, 'customer');
  const second = await other.newPage();
  for (const one of [page, second]) {
    await one.goto(`/trips/${trip.id}/book`);
    await one.getByLabel('Departure').selectOption({ index: 1 });
  }
  await Promise.all([page, second].map((one) => one.getByRole('button', { name: 'Keep these seats' }).click()));
  await expect(async () => {
    const kept = await Promise.all([page, second].map((one) => one.getByText('Your seats are kept until').isVisible()));
    expect(kept.filter(Boolean)).toHaveLength(1);
  }).toPass({ timeout: 8000 });
  expect(await query('SELECT seats_taken FROM departures WHERE id = $1', [trip.departureId])).toEqual([{ seats_taken: 2 }]);
  await other.close();
});
