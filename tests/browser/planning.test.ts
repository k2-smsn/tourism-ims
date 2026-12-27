import { addPerson, expect, hold, query, replay, signInAs, test } from './world';

const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

test('a tour goes from an idea to a day that visitors can see @phone', async ({ page, context }) => {
  const name = `Lagoon week ${crypto.randomUUID().slice(0, 6)}`;
  const guide = await addPerson('tour_guide', `Tala ${name.slice(-6).replace(/\d/g, 'x')}`);
  await signInAs(context, 'manager');
  await page.goto('/staff/services');
  await page.getByRole('button', { name: 'Add a service' }).click();
  const sheet = page.getByRole('dialog', { name: 'Add a service' });
  await sheet.getByLabel('How it is sold').selectOption('scheduled');
  await sheet.getByLabel('Name', { exact: true }).fill(name);
  await sheet.getByLabel('Place').fill('El Nido');
  await sheet.getByLabel('Picture').selectOption('sea');
  await sheet.getByLabel('In one sentence').fill('Five lagoons, no hurry.');
  await sheet.getByLabel('Description').fill('Day one is for the boat.');
  await sheet.getByLabel('Days', { exact: true }).fill('5');
  await sheet.getByLabel('Passport').check();
  await sheet.getByRole('button', { name: 'Add service' }).click();
  // The price is missing. Everything that was typed has to stay.
  await expect(sheet.getByLabel('Price for one person')).toBeFocused();
  await expect(sheet.getByLabel('Description')).toHaveValue('Day one is for the boat.');
  await expect(sheet.getByLabel('How it is sold')).toHaveValue('scheduled');
  await expect(sheet.getByLabel('Passport')).toBeChecked();
  await sheet.getByLabel('Price for one person').fill('18,500');
  await sheet.getByRole('button', { name: 'Add service' }).click();
  await expect(page.getByRole('heading', { name })).toBeVisible();

  const id = new URL(page.url()).searchParams.get('id');
  expect((await page.request.get(`/trips/${id}`)).status()).toBe(404);
  await page.getByRole('button', { name: 'Publish' }).click();
  await page.getByRole('button', { name: 'Publish it' }).click();
  await expect(page.getByText('Published')).toBeVisible();

  await page.goto('/staff/departures');
  await page.getByRole('button', { name: 'Add a departure' }).click();
  await page.getByLabel('Tour', { exact: true }).selectOption({ label: name });
  await page.getByLabel('First day').fill(inDays(40));
  await page.getByLabel('Seats').fill('12');
  await page.getByRole('dialog').getByRole('button', { name: 'Add departure' }).click();
  await page.getByRole('button', { name: 'Assign a guide' }).click();
  await page.getByRole('dialog').getByLabel('Guide').selectOption({ label: guide.name });
  await page.getByRole('dialog').getByRole('button', { name: 'Save guide' }).click();
  await expect(page.getByRole('definition').filter({ hasText: guide.name })).toBeVisible();

  await page.goto(`/trips/${id}`);
  await expect(page.getByRole('heading', { name })).toBeVisible();
  await expect(page.getByText('12 seats left')).toBeVisible();
});

test('a guide leads only the own departure', async ({ page, context }) => {
  const [service] = await query<{ id: string }>(
    `INSERT INTO services (name, kind, place, scene, summary, description, days, price, down_payment_percent)
     VALUES ($1, 'scheduled', 'Baguio', 'mountain', 'Pines', 'Pines and fog', 1, 100000, 30) RETURNING id`,
    [`Pines ${crypto.randomUUID()}`],
  );
  const guide = await signInAs(context, 'tour_guide');
  const add = async (guideId: number | null, day: string) =>
    (await query<{ id: string }>('INSERT INTO departures (service_id, starts_on, ends_on, seats, guide_id) VALUES ($1, $2, $2, 5, $3) RETURNING id', [service?.id, day, guideId]))[0]?.id;
  const mine = await add(guide.id, inDays(0));
  await page.goto('/staff/guide');
  await page.getByRole('button', { name: 'Finish the tour' }).click();
  const request = await hold(page, () => page.getByRole('button', { name: 'The tour is over' }).click());

  const statusOf = async () => (await query<{ status: string }>('SELECT status FROM departures WHERE id = $1', [mine]))[0]?.status;
  for (const role of ['tour_guide', 'manager', 'travel_staff', 'customer'] as const) {
    await signInAs(context, role);
    await replay(page, request);
    expect(await statusOf(), role).toBe('open');
  }
});

test('leave is asked for, answered and shown', async ({ page, context }) => {
  const name = `Ramon ${crypto.randomUUID().replace(/[^a-z]/g, '')}`;
  const person = await signInAs(context, 'accounting', name);
  await page.goto('/staff/leave');
  await page.getByRole('button', { name: 'Ask for leave' }).click();
  await page.getByLabel('First day').fill(inDays(10));
  await page.getByLabel('Last day').fill(inDays(12));
  await page.getByLabel('Reason').fill('My sister gets married');
  await page.getByRole('button', { name: 'Send request' }).click();
  await expect(page.getByText('Waiting for an answer')).toBeVisible();

  await signInAs(context, 'manager');
  await page.goto('/staff/employees');
  await page.getByRole('listitem').filter({ hasText: name }).getByRole('button', { name: 'Answer' }).click();
  await page.getByRole('dialog').getByLabel('Answer').selectOption('approved');
  await page.getByRole('dialog').getByRole('button', { name: 'Send answer' }).click();
  await expect(page.getByRole('listitem').filter({ hasText: name }).getByText('Away')).toBeVisible();
  expect(await query("SELECT 1 FROM leaves WHERE account_id = $1 AND status = 'approved'", [person.id])).toHaveLength(1);
});

test('a trip that does not exist gives a page and not a fault', async ({ page }) => {
  for (const id of ['0', '-1', 'abc', '999999999', '99999999999999999999', "1'", '%00']) {
    expect((await page.goto(`/trips/${id}`))?.status(), id).toBe(404);
  }
});
