import type { Role } from '../../src/modules/access/roles';
import { addPerson, expect, query, signIn, signInAs, test, type Person } from './world';

const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const photo = {
  name: 'id.png',
  mimeType: 'image/png',
  buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==', 'base64'),
};

// A paid trip for one person that needs a passport, on a departure with a guide and an order for this member of staff.
async function addTrip(customer: Person, guide: Person, worker: Person): Promise<number> {
  const [row] = await query<{ id: string }>(
    `WITH s AS (INSERT INTO services (name, kind, place, scene, summary, description, days, price, down_payment_percent, documents)
                VALUES ($1, 'scheduled', 'Taipei', 'city', 'City', 'A city', 3, 500000, 30, '{passport}') RETURNING id),
          d AS (INSERT INTO departures (service_id, starts_on, ends_on, seats, seats_taken, guide_id) SELECT id, $3::date, $3::date + 2, 5, 1, $4 FROM s RETURNING id),
          c AS (SELECT id FROM customers WHERE account_id = $2),
          i AS (INSERT INTO invoices (customer_id, title, down_payment, first_due_on, balance_due_on) SELECT id, $1, 0, $3::date, $3::date FROM c RETURNING id),
          b AS (INSERT INTO bookings (customer_id, service_id, departure_id, invoice_id, starts_on, ends_on, people, status, held_until)
                SELECT c.id, s.id, d.id, i.id, $3::date, $3::date + 2, 1, 'confirmed', now() FROM c, s, d, i RETURNING id),
          o AS (INSERT INTO service_orders (booking_id, assigned_to) SELECT id, $5 FROM b)
     SELECT id FROM b`,
    [`Taipei ${crypto.randomUUID()}`, customer.id, inDays(45), guide.id, worker.id],
  );
  return Number(row?.id);
}

test('a trip gets ready when its passport is checked @phone', async ({ page, context, browser }) => {
  const [guide, worker, customer] = [await addPerson('tour_guide'), await addPerson('travel_staff', 'Wes Tan'), await addPerson('customer', 'Iris Lopez')];
  await signIn(context, customer);
  const bookingId = await addTrip(customer, guide, worker);
  await page.goto(`/my-trips/${bookingId}`);
  await expect(page.getByRole('img', { name: '4 of 6 checks are done' })).toBeVisible();
  await expect(page.getByText('2 things need you.')).toBeVisible();
  await page.getByRole('button', { name: 'Add a traveler' }).click();
  const sheet = page.getByRole('dialog', { name: 'Add a traveler' });
  await sheet.getByLabel('Full name').fill('Iris Lopez');
  await sheet.getByLabel('Birthdate').fill('1993-03-03');
  await sheet.getByLabel('Passport number').fill('P7654321');
  await sheet.getByLabel('Last day of the passport').fill(inDays(1200));
  await sheet.getByLabel('Who do we call in an emergency?').fill('Joel Lopez, 0900 555 0166');
  await sheet.getByLabel('Food, health, help').fill('Uses a cane');
  await sheet.getByRole('button', { name: 'Add traveler' }).click();
  await expect(page.getByRole('img', { name: '5 of 6 checks are done' })).toBeVisible();
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await page.getByLabel('File', { exact: true }).setInputFiles(photo);
  await page.getByRole('button', { name: 'Send the file' }).click();
  await expect(page.getByText('Nothing for you to do now.')).toBeVisible();
  const path = (await page.getByRole('link', { name: 'Open' }).getAttribute('href')) ?? '';

  // The file opens for its customer and the person who works on the trip.
  const statuses: Record<string, number> = { own: (await page.request.get(path)).status() };
  for (const role of ['customer', 'travel_staff', 'tour_guide', 'administrator', 'accounting', 'manager'] as Role[]) {
    const other = await browser.newContext({ baseURL: new URL(page.url()).origin });
    await signInAs(other, role);
    statuses[role] = (await other.request.get(path)).status();
    await other.close();
  }
  await signIn(context, guide);
  statuses.guide = (await page.request.get(path)).status();
  await page.goto('/staff/guide');
  await expect(page.getByText('Uses a cane')).toBeVisible();
  expect(await page.content()).not.toContain('P7654321');
  expect(statuses).toEqual({ own: 200, customer: 404, travel_staff: 404, tour_guide: 404, administrator: 404, accounting: 404, manager: 404, guide: 404 });

  // Staff who do not work on this trip see that, and no passport.
  await signInAs(context, 'travel_staff');
  await page.goto(`/staff/bookings?id=${bookingId}`);
  await expect(page.getByText(`Only ${worker.name} works on this trip.`)).toBeVisible();
  expect(await page.content()).not.toContain('P7654321');
  await signInAs(context, 'manager');
  await page.goto(`/staff/bookings?id=${bookingId}`);
  await expect(page.getByRole('img', { name: '5 of 6 checks are done' })).toBeVisible();
  expect(await page.content()).not.toContain('P7654321');

  await signIn(context, worker);
  await page.goto(`/staff/bookings?id=${bookingId}`);
  await page.getByRole('button', { name: 'Check', exact: true }).click();
  await page.getByRole('dialog').getByLabel('Answer').selectOption('verified');
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Everything is done. This trip can leave.')).toBeVisible();

  await signIn(context, customer);
  await page.goto(`/my-trips/${bookingId}`);
  await expect(page.getByRole('img', { name: '6 of 6 checks are done' })).toBeVisible();

  // Long after the trip the passport is deleted, and nobody is asked for it again.
  const passport = page.locator('a[href^="/files/documents/"]');
  await expect(passport).toBeVisible();
  await query('UPDATE bookings SET starts_on = starts_on - 90, ends_on = ends_on - 90 WHERE id = $1', [bookingId]);
  await query('DELETE FROM traveler_documents WHERE traveler_id IN (SELECT id FROM travelers WHERE booking_id = $1)', [bookingId]);
  await page.reload();
  await expect(page.getByText(/^Born /)).toBeVisible();
  await expect(passport).toHaveCount(0);
  await expect(page.getByText('Missing')).toHaveCount(0);
  await expect(page.getByRole('img', { name: /checks are done/ })).toHaveCount(0);
});
