import type { Role } from '../../src/modules/access/roles';
import { expect, forgetShowcase, hold, query, replay, signInAs, test } from './world';

const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

async function addService(): Promise<number> {
  const [service] = await query<{ id: string }>(
    `INSERT INTO services (name, kind, place, scene, summary, description, days, down_payment_percent, published)
     VALUES ($1, 'on_request', 'Asia', 'sea', 'Yours', 'Say what you want', 5, 30, true) RETURNING id`,
    [`Private days ${crypto.randomUUID()}`],
  );
  await forgetShowcase();
  return Number(service?.id);
}

test('a trip on request goes from a wish to a booking', async ({ page, context }) => {
  const serviceId = await addService();
  const customer = await signInAs(context, 'customer', 'Nina Valdez');
  const session = await context.cookies();
  await page.goto(`/trips/${serviceId}`);
  await page.getByRole('link', { name: 'Ask for a price' }).click();
  await page.getByLabel('First day').fill(inDays(50));
  await page.getByLabel('How many people?').fill('8');
  await page.getByLabel('What do you have in mind?').fill('Birds and quiet');
  await page.getByRole('button', { name: 'Ask for a price' }).click();
  await expect(page.getByText('Waiting for a price')).toBeVisible();
  const quotationId = page.url().split('/').pop();

  await signInAs(context, 'travel_staff');
  await page.goto(`/staff/quotations?id=${quotationId}`);
  await page.getByRole('button', { name: 'Send a price' }).click();
  await page.getByLabel(/Price for all 8 people/).fill('120,000');
  await page.getByLabel('The plan').fill('A boat and a tent');
  await page.getByRole('button', { name: 'Send to the customer' }).click();
  await expect(page.getByRole('button', { name: 'Send again' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Customer accepts' })).toBeHidden();

  await context.clearCookies();
  await context.addCookies(session);
  await page.goto(`/my-trips/quotations/${quotationId}`);
  await page.getByRole('button', { name: 'Accept the price' }).click();
  const request = await hold(page, () => page.getByRole('button', { name: 'Accept and book' }).click());
  const bookings = () => query('SELECT 1 FROM bookings b JOIN customers c ON c.id = b.customer_id WHERE c.account_id = $1', [customer.id]);
  for (const role of ['customer', 'travel_staff', 'manager', 'accounting', 'administrator', 'tour_guide'] as Role[]) {
    await signInAs(context, role);
    if (role === 'customer') expect((await page.request.get(`/my-trips/quotations/${quotationId}`)).status()).toBe(404);
    await replay(page, request);
    expect(await bookings(), role).toEqual([]);
  }
  await context.clearCookies();
  await context.addCookies(session);
  await replay(page, request);
  await replay(page, request);
  expect(await bookings()).toHaveLength(1);
  await page.goto('/my-trips');
  await expect(page.getByText('Waiting for payment')).toBeVisible();
});

test('travel staff book for somebody who came to the office', async ({ page, context }) => {
  await signInAs(context, 'travel_staff');
  const [customer] = await query<{ id: string }>("INSERT INTO customers (name, phone) VALUES ('Rosa Delgado', '0900 555 0177') RETURNING id");
  await page.goto(`/staff/customers?id=${customer?.id}`);
  await page.getByRole('link', { name: 'Book a trip for them' }).click();
  await page.getByRole('link', { name: 'Cordillera on foot' }).click();
  await page.getByLabel('First day').fill(inDays(33));
  await page.getByRole('button', { name: 'Book the trip' }).click();
  await expect(page.getByRole('heading', { name: 'Cordillera on foot' })).toBeVisible();
  // This customer has no account, so staff send the receipt.
  await expect(page.getByRole('button', { name: 'Send a payment' })).toBeVisible();
  for (const address of ['/staff/bookings/new', '/staff/bookings/new?customer=0', '/staff/bookings/new?customer=999999']) {
    expect((await page.request.get(address)).status(), address).toBe(404);
  }
});
