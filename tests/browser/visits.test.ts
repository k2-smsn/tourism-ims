import { addPerson, expect, signIn, test } from './world';

test('a customer asks for a visit, and the office confirms and moves it @phone', async ({ page, context }) => {
  const [customer, worker] = [await addPerson('customer', 'Noa Villar'), await addPerson('travel_staff', 'Pia Cortez')];
  // The first working day after a week, and the one after it.
  const days = [7, 8, 9, 10].map((days) => new Date(Date.now() + days * 86_400_000)).filter((day) => day.getUTCDay() !== 0).map((day) => day.toISOString().slice(0, 10));
  await signIn(context, customer);
  await page.goto('/appointments');
  await page.getByRole('button', { name: 'Ask for a visit' }).click();
  const sheet = page.getByRole('dialog', { name: 'Ask for a visit' });
  await sheet.getByLabel('Day').fill(days[0] ?? '');
  await sheet.getByLabel('Hour').selectOption({ label: '10:00 AM' });
  await sheet.getByLabel('What is it about?').fill('A trip for my parents');
  await sheet.getByRole('button', { name: 'Send request' }).click();
  await expect(page.getByText('To be confirmed')).toBeVisible();

  await signIn(context, worker);
  await page.goto('/staff/appointments?show=pending');
  await page.getByRole('link', { name: /Noa Villar/ }).click();
  await page.getByRole('button', { name: 'Confirm' }).click();
  await page.getByRole('dialog', { name: 'Confirm this visit?' }).getByRole('button', { name: 'Confirm' }).click();
  await expect(page.getByRole('definition').filter({ hasText: 'Pia Cortez' })).toBeVisible();
  await page.getByRole('button', { name: 'Move' }).click();
  const moving = page.getByRole('dialog', { name: 'Move this visit' });
  await moving.getByRole('button', { name: 'Move visit' }).click();
  await expect(moving.getByRole('alert')).toHaveText(/already at this time/);
  await moving.getByLabel('Day').fill(days[1] ?? '');
  await moving.getByLabel('Hour').selectOption({ label: '3:00 PM' });
  await moving.getByRole('button', { name: 'Move visit' }).click();
  await expect(page.getByRole('heading', { name: /3:00 PM/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Finish' })).toHaveCount(0);

  await signIn(context, customer);
  await page.goto('/appointments');
  await expect(page.getByText('The office changed the time. Pia Cortez expects you.')).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Cancel my visit' }).click();
  await expect(page.getByText('No visits planned')).toBeVisible();
  await expect(page.getByText('Cancelled')).toBeVisible();
});
