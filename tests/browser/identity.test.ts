import type { Page } from '@playwright/test';
import { hashOf } from '../../src/modules/identity/codes';
import { addPerson, expect, hold, linkIn, mailTo, PASSWORD, query, replay, signInAs, test } from './world';

const freshEmail = () => `guest.${crypto.randomUUID().slice(0, 8)}@islaya.example`;
const statusOf = async (id: number) => (await query<{ status: string }>('SELECT status FROM accounts WHERE id = $1', [id]))[0]?.status;

async function signIn(page: Page, email: string, password = PASSWORD) {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

test('a visitor creates an account and signs in again @phone', async ({ page }) => {
  const email = freshEmail();
  await page.goto('/');
  await page.getByRole('link', { name: 'Sign in' }).click();
  await page.getByRole('main').getByRole('link', { name: 'Create an account' }).click();
  await expect(page.getByRole('heading', { name: 'Create an account' })).toBeVisible();
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send me the link' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();

  await page.goto(linkIn((await mailTo(email)).text));
  await page.getByLabel('Your name').fill('Lia Santos');
  await page.getByLabel('Password', { exact: true }).fill('short');
  await page.getByLabel(/may use my details/).check();
  await page.getByLabel('Password', { exact: true }).evaluate((field: HTMLInputElement) => field.removeAttribute('minlength'));
  await page.getByRole('button', { name: 'Create my account' }).click();
  await expect(page.getByLabel('Password', { exact: true })).toBeFocused();
  await expect(page.getByLabel('Your name')).toHaveValue('Lia Santos');
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Create my account' }).click();
  await expect(page).toHaveURL(/\/my-trips$/);

  const menu = page.getByText('Menu', { exact: true });
  if (await menu.isVisible()) await menu.click();
  await page.getByRole('button', { name: 'Sign out' }).locator('visible=true').click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await signIn(page, email);
  await expect(page.getByRole('heading', { name: 'My trips' })).toBeVisible();
});

test('a wrong password keeps the email and never sends the password back', async ({ page }) => {
  const person = await addPerson('customer');
  await signIn(page, person.email, 'Wrong2026');
  await expect(page.getByRole('alert').filter({ hasText: /incorrect/ })).toBeVisible();
  await expect(page.getByLabel('Email')).toHaveValue(person.email);
  expect(await page.content()).not.toContain('Wrong2026');
});

test('a forgotten password is replaced once', async ({ page }) => {
  const person = await addPerson('manager');
  await page.goto('/forgot-password');
  await page.getByLabel('Email').fill(person.email);
  await page.getByRole('button', { name: 'Send me the link' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  const link = linkIn((await mailTo(person.email)).text);
  await page.goto(link);
  await page.getByLabel('New password', { exact: true }).fill('Lantern2027');
  await page.getByRole('button', { name: 'Save password' }).click();
  await expect(page.getByText('Your new password is saved')).toBeVisible();
  await page.goto(link);
  await expect(page.getByRole('heading', { name: 'This link no longer works' })).toBeVisible();
});

test('wrong passwords of a stranger do not lock out a browser that is known', async ({ page, context, browser }) => {
  const person = await addPerson('customer');
  const useUpAttempts = () =>
    query("INSERT INTO attempts (kind, email_hash, address) SELECT 'password', $1, '198.51.100.9' FROM generate_series(1, 5)", [hashOf(person.email)]);
  const signOut = () => context.clearCookies({ name: 'islaya' });
  await signIn(page, person.email);
  await expect(page.getByRole('heading', { name: 'My trips' })).toBeVisible();
  const known = (await context.cookies()).find(({ name }) => name === 'islaya-browser');
  expect(known).toMatchObject({ httpOnly: true, sameSite: 'Lax', path: '/' });

  await signOut();
  await useUpAttempts();
  const elsewhere = await (await browser.newContext({ baseURL: new URL(page.url()).origin })).newPage();
  await signIn(elsewhere, person.email);
  await expect(elsewhere.getByRole('alert').filter({ hasText: /Too many attempts/ })).toBeVisible();
  await signIn(page, person.email);
  await expect(page.getByRole('heading', { name: 'My trips' })).toBeVisible();

  // The way in for a new browser is a new password, and the stranger cannot close it again.
  await elsewhere.goto('/forgot-password');
  await elsewhere.getByLabel('Email').fill(person.email);
  await elsewhere.getByRole('button', { name: 'Send me the link' }).click();
  await expect(elsewhere.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  await elsewhere.goto(linkIn((await mailTo(person.email)).text));
  await elsewhere.getByLabel('New password', { exact: true }).fill('Lantern2027');
  await elsewhere.getByRole('button', { name: 'Save password' }).click();
  await expect(elsewhere.getByText('Your new password is saved')).toBeVisible();
  await useUpAttempts();
  await signIn(elsewhere, person.email, 'Lantern2027');
  await expect(elsewhere.getByRole('heading', { name: 'My trips' })).toBeVisible();
  await elsewhere.context().close();
  await signOut();
  await signIn(page, person.email, 'Lantern2027');
  await expect(page.getByRole('alert').filter({ hasText: /Too many attempts/ })).toBeVisible();
});

test('an administrator invites, closes and opens an account @phone', async ({ page, context }) => {
  await signInAs(context, 'administrator');
  const email = freshEmail();
  await page.goto('/staff/accounts');
  await page.getByRole('button', { name: 'Invite staff' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByLabel('Name', { exact: true }).fill('Mika Cruz');
  await sheet.getByLabel('Work email').fill(email);
  await sheet.getByLabel('Role').selectOption('manager');
  await sheet.getByRole('button', { name: 'Send the invitation' }).click();
  await expect(sheet).toBeHidden();
  expect((await mailTo(email)).text).toContain('/choose-password?link=');

  await page.getByRole('searchbox').fill(email);
  await page.getByRole('button', { name: 'Search' }).click();
  await page.getByRole('link', { name: /Mika Cruz/ }).click();
  await page.getByRole('button', { name: 'Close the account' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Close the account' }).click();
  await expect(page.getByRole('button', { name: 'Open the account' })).toBeVisible();
});

test('a form request works for the administrator and for nobody else', async ({ page, context }) => {
  await signInAs(context, 'administrator');
  const target = await addPerson('manager');
  await page.goto(`/staff/accounts?id=${target.id}`);
  await page.getByRole('button', { name: 'Close the account' }).click();
  const request = await hold(page, () => page.getByRole('dialog').getByRole('button', { name: 'Close the account' }).click());

  for (const role of ['manager', 'accounting', 'customer'] as const) {
    await signInAs(context, role);
    await replay(page, request);
    expect(await statusOf(target.id), role).toBe('active');
  }
  await context.clearCookies();
  await replay(page, request);
  expect(await statusOf(target.id), 'signed out').toBe('active');

  await signInAs(context, 'administrator');
  await replay(page, request);
  expect(await statusOf(target.id), 'administrator').toBe('inactive');
});

test('a form request from another website is refused', async ({ page, context }) => {
  await signInAs(context, 'administrator');
  const target = await addPerson('manager');
  await page.goto(`/staff/accounts?id=${target.id}`);
  await page.getByRole('button', { name: 'Close the account' }).click();
  const request = await hold(page, () => page.getByRole('dialog').getByRole('button', { name: 'Close the account' }).click());
  const headers = { ...(await request.allHeaders()), origin: 'https://elsewhere.example' };
  const answer = await page.request.post(request.url(), { headers, data: request.postDataBuffer() ?? undefined });
  expect(answer.status()).toBe(500);
  expect(await statusOf(target.id)).toBe('active');
});

test('strange addresses give a page and never a fault', async ({ page, context }) => {
  await signInAs(context, 'administrator');
  for (const values of ['id=0', 'id=-1', 'id=99999999999999999999', 'id=1&id=2', 'id=abc', 'page=-5', 'page=1e9', 'page=x', 'role=king', 'status=%00', 'search=%25%27%22%3Cscript%3E', `search=${'a'.repeat(3000)}`]) {
    const answer = await page.goto(`/staff/accounts?${values}`);
    expect(answer?.status(), values).toBeLessThan(500);
  }
  for (const path of ['/sign-up/finish?link=a&link=b', '/choose-password?link=%00', '/choose-password']) {
    await page.goto(path);
    await expect(page.getByRole('heading', { name: 'This link no longer works' }), path).toBeVisible();
  }
});

test('private pages are never kept by a browser or a network', async ({ page, context }) => {
  await signInAs(context, 'administrator');
  const answer = await page.goto('/staff/accounts');
  expect(answer?.headers()['cache-control']).toContain('no-store');
  expect(answer?.headers()['content-security-policy']).toMatch(/script-src 'self' 'nonce-/);
});
