import { expect, query, signInAs, test } from './world';

test('travel staff add a customer, and the manager only looks', async ({ page, context }) => {
  await signInAs(context, 'travel_staff');
  await page.goto('/staff/customers');
  await page.getByRole('button', { name: 'Add a customer' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByLabel('Name', { exact: true }).fill('Benito Luna');
  await sheet.getByRole('button', { name: 'Add customer' }).click();
  await expect(sheet.getByRole('alert')).toHaveText(/be reached/);
  await expect(sheet.getByLabel('Name', { exact: true })).toHaveValue('Benito Luna');
  await sheet.getByLabel('Phone').fill('0900 123 4567');
  await sheet.getByRole('button', { name: 'Add customer' }).click();
  await expect(page.getByRole('heading', { name: 'Benito Luna' })).toBeVisible();
  const address = page.url();

  await signInAs(context, 'manager');
  await page.goto(address);
  await expect(page.getByRole('heading', { name: 'Benito Luna' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Edit' })).toHaveCount(0);
});

test('text from people is never run as code', async ({ page, context }) => {
  await signInAs(context, 'travel_staff');
  const code = '<img src=x onerror="document.title=1">';
  const [row] = await query<{ id: string }>("INSERT INTO customers (name, phone, note) VALUES ('Odd Name', '0900 000 0001', $1) RETURNING id", [code]);
  await page.goto(`/staff/customers?id=${row?.id}`);
  await expect(page.getByRole('paragraph').filter({ hasText: code })).toBeVisible();
  await expect(page).toHaveTitle('Customers · Islaya');
});

test('a changed setting shows on the contact page and in the trail', async ({ page, context }) => {
  await signInAs(context, 'administrator');
  await page.goto('/staff/settings');
  const line = page.getByRole('listitem').filter({ hasText: 'Office phone' });
  await line.getByRole('button', { name: 'Change' }).click();
  await page.getByRole('dialog').getByLabel('New value').fill('0900 987 6543');
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect(line.getByText('0900 987 6543')).toBeVisible();
  await page.goto('/contact');
  await expect(page.getByText('0900 987 6543')).toBeVisible();
  await page.goto('/staff/audit?subject=Settings&check=yes');
  await expect(page.getByText('The trail is whole.')).toBeVisible();
  await expect(page.getByText('Office phone').first()).toBeVisible();
});

test('a customer edits only the phone and address', async ({ page, context }) => {
  const person = await signInAs(context, 'customer', 'Lia Santos');
  await page.goto('/account');
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByRole('dialog').getByLabel('Phone').fill('0900 222 3333');
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('0900 222 3333')).toBeVisible();
  const rows = await query('SELECT 1 FROM customers WHERE phone = $1 AND account_id = $2', ['0900 222 3333', person.id]);
  expect(rows).toHaveLength(1);
});
