import { addPerson, expect, query, signIn, signInAs, test } from './world';

test('an announcement reaches the staff, and the number in the menu goes away @phone', async ({ page, context, isMobile }) => {
  const guide = await addPerson('tour_guide');
  const title = `New jackets ${crypto.randomUUID().slice(0, 8)}`;
  await signInAs(context, 'manager');
  await page.goto('/messages');
  await page.getByRole('button', { name: 'Write an announcement' }).click();
  const sheet = page.getByRole('dialog', { name: 'Write an announcement' });
  await sheet.getByLabel('Who reads it?').selectOption('staff');
  await sheet.getByLabel('Title').fill(title);
  await sheet.getByLabel('Text').fill('Pick yours up at the office.\n<b>Before Friday</b>');
  await sheet.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText(title)).toBeVisible();

  await signIn(context, guide);
  await page.goto('/staff/guide');
  if (isMobile) await page.locator('summary').click();
  await page.getByRole('link', { name: /Messages.*waiting/ }).click();
  await expect(page.getByText('<b>Before Friday</b>')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Write an announcement' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Mark all as read' }).click();
  await expect(page.getByRole('button', { name: 'Mark as read' })).toHaveCount(0);
  if (isMobile) await page.locator('summary').click();
  await expect(page.getByRole('link', { name: 'Messages', exact: true })).toBeVisible();
});

test('a message opens its page, and only for the person it is for', async ({ page, context }) => {
  const [owner, stranger] = [await addPerson('customer'), await addPerson('customer')];
  const [row] = await query<{ id: string }>(
    "INSERT INTO notifications (account_id, title, text, path) VALUES ($1, 'Your visit is confirmed', 'Come at nine', '/appointments') RETURNING id",
    [owner.id],
  );
  await query("INSERT INTO notifications (account_id, title, text, path) VALUES ($1, 'Another one', 'Text', '/appointments')", [stranger.id]);
  await signIn(context, stranger);
  await page.goto('/messages');
  await expect(page.getByText('Your visit is confirmed')).toHaveCount(0);
  // The form is changed by hand to ask for the message of somebody else.
  await page.locator('input[name=messageId]').first().evaluate((field, id) => field.setAttribute('value', id), row?.id ?? '');
  await page.getByRole('button', { name: 'Open' }).click();
  await expect(page.getByText('That message does not exist.')).toBeVisible();
  await signIn(context, owner);
  await page.goto('/messages');
  await page.getByRole('button', { name: 'Open' }).click();
  await expect(page).toHaveURL(/\/appointments$/);
  expect(await query('SELECT 1 FROM notifications WHERE id = $1 AND read_at IS NOT NULL', [row?.id])).toHaveLength(1);
});
