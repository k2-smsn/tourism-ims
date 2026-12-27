import type { Role } from '../../src/modules/access/roles';
import { addPerson, expect, hold, query, replay, signInAs, test } from './world';

const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

// A confirmed trip with two open tasks. It goes to nobody at first.
async function addOrder(): Promise<{ orderId: number; name: string }> {
  const name = `Falls ${crypto.randomUUID().slice(0, 8)}`;
  const customer = await addPerson('customer', 'Olive Reyes');
  const [row] = await query<{ id: string }>(
    `WITH s AS (INSERT INTO services (name, kind, place, scene, summary, description, days, price, down_payment_percent)
                VALUES ($1, 'any_date', 'Laguna', 'mountain', 'Falls', 'Water', 2, 500000, 30) RETURNING id),
          c AS (SELECT id FROM customers WHERE account_id = $2),
          i AS (INSERT INTO invoices (customer_id, title, down_payment, first_due_on, balance_due_on)
                SELECT id, $1, 0, $3::date, $3::date FROM c RETURNING id),
          b AS (INSERT INTO bookings (customer_id, service_id, invoice_id, starts_on, ends_on, people, status, held_until)
                SELECT c.id, s.id, i.id, $3::date, $3::date + 1, 2, 'confirmed', now() FROM c, s, i RETURNING id),
          o AS (INSERT INTO service_orders (booking_id) SELECT id FROM b RETURNING id),
          t AS (INSERT INTO order_tasks (order_id, kind, title, due_on)
                SELECT o.id, k.kind::task_kind, k.title, $3::date FROM o, (VALUES ('reservation', 'Book the hut'), ('preparation', 'Send the map')) k (kind, title))
     SELECT id FROM o`,
    [name, customer.id, inDays(30)],
  );
  return { orderId: Number(row?.id), name };
}

test('an order is assigned, worked on and seen only by its person', async ({ page, context }) => {
  const { orderId } = await addOrder();
  const worker = await signInAs(context, 'travel_staff', `Kim ${crypto.randomUUID().replace(/[^a-z]/g, '')}`);
  const session = await context.cookies();
  await page.goto(`/staff/orders?id=${orderId}`);
  await expect(page.getByText('Choose an order to see its tasks.')).toBeVisible();

  await signInAs(context, 'manager');
  await page.goto(`/staff/orders?id=${orderId}`);
  await expect(page.getByRole('button', { name: 'Done' })).toBeHidden();
  await page.getByRole('button', { name: 'Assign' }).click();
  await page.getByLabel('Travel staff').selectOption({ label: worker.name });
  await page.getByRole('button', { name: 'Assign the order' }).click();
  await expect(page.getByRole('definition').filter({ hasText: worker.name })).toBeVisible();

  await context.clearCookies();
  await context.addCookies(session);
  await page.goto(`/staff/orders?id=${orderId}`);
  const hut = page.getByRole('listitem').filter({ hasText: 'Book the hut' });
  await hut.getByRole('button', { name: 'Done' }).click();
  await hut.getByLabel('Supplier').selectOption({ label: 'Mangrove House' });
  await hut.getByLabel('Their reference').fill('HUT 12');
  await hut.getByRole('button', { name: 'It is done' }).click();
  await expect(page.getByText('Mangrove House, reference HUT 12')).toBeVisible();

  const map = page.getByRole('listitem').filter({ hasText: 'Send the map' });
  await map.getByRole('button', { name: 'Skip' }).click();
  await map.getByLabel('Why is it not needed?').fill('They live there');
  const request = await hold(page, () => map.getByRole('button', { name: 'Skip it' }).click());
  const open = () => query("SELECT 1 FROM order_tasks WHERE order_id = $1 AND status = 'to_do'", [orderId]);
  for (const role of ['travel_staff', 'manager', 'accounting', 'tour_guide', 'administrator', 'customer'] as Role[]) {
    await signInAs(context, role);
    await replay(page, request);
    expect(await open(), role).toHaveLength(1);
  }
  await context.clearCookies();
  await context.addCookies(session);
  await replay(page, request);
  expect(await open()).toHaveLength(0);
});

test('travel staff keep the list of suppliers', async ({ page, context }) => {
  await signInAs(context, 'travel_staff');
  const name = `Reef Divers ${crypto.randomUUID().slice(0, 6)}`;
  await page.goto('/staff/suppliers');
  await page.getByRole('button', { name: 'Add a supplier' }).click();
  const sheet = page.getByRole('dialog', { name: 'Add a supplier' });
  await sheet.getByLabel('Name').fill('Mangrove House');
  await sheet.getByLabel('What they do').selectOption('activity');
  await sheet.getByRole('button', { name: 'Add supplier' }).click();
  await expect(sheet.getByText('A supplier with this name exists already.')).toBeVisible();
  await expect(sheet.getByLabel('What they do')).toHaveValue('activity');
  await sheet.getByLabel('Name').fill(name);
  await sheet.getByRole('button', { name: 'Add supplier' }).click();
  await expect(page.getByRole('heading', { name })).toBeVisible();
  await page.getByRole('button', { name: 'Close', exact: true }).first().click();
  await page.getByRole('button', { name: 'Close it' }).click();
  await expect(page.getByRole('button', { name: 'Open again' })).toBeVisible();
});
