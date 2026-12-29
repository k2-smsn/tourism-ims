import { readdir } from 'node:fs/promises';
import { newCode } from '../../src/modules/identity/codes';
import type { Page } from '@playwright/test';
import { sleeperControl, sleepySite, WAKE_TAKES } from './settings';
import { addPerson, expect, PASSWORD, query, signIn, test } from './world';

// These tests share one database that falls asleep, so they run one after the other.
test.describe.configure({ mode: 'serial' });
test.use({ baseURL: sleepySite });

const control = async (path: string) => Number(await (await fetch(`${sleeperControl}${path}`)).text());
const fallAsleep = () => control('/sleep');
const askedTheDatabase = () => control('/');
const waiting = (page: Page) => page.getByRole('heading', { name: 'Getting things ready' });

// Every page and every file address of the app, with a number where one is needed.
async function everyAddress(): Promise<string[]> {
  const files = (await readdir('src/app', { recursive: true })).map((file) => `/${file.replaceAll('\\', '/')}`);
  const paths = files
    .filter((file) => /\/(page\.tsx|route\.ts)$/.test(file))
    .map((file) => file.replace(/\/[^/]+$/, '').replace(/\/\([^)]+\)/g, '').replace('[...missing]', 'nothing') || '/');
  return [...paths, '/robots.txt', '/ready', '/staff/trips?id=1'].flatMap((path) => (path.includes('[id]') ? [path.replace('[id]', '1'), path.replace('[id]', '999999')] : [path]));
}

test('visitors never wake the database, whatever address they open', async ({ page }) => {
  // The very first visitor of a new system makes the copy that all others see.
  await page.goto('/trips');
  const addresses = await everyAddress();
  expect(addresses).toEqual(expect.arrayContaining(['/', '/trips/1/book', '/staff/bookings', '/files/documents/1', '/nothing']));
  for (const address of addresses) {
    await fallAsleep();
    expect((await page.request.get(address, { maxRedirects: 0 })).status(), address).toBeLessThan(500);
    expect(await askedTheDatabase(), address).toBe(0);
  }
  // A cookie or a link that somebody made up changes nothing.
  const Cookie = `islaya=${'x'.repeat(43)}.${'y'.repeat(43)}`;
  await fallAsleep();
  for (const address of addresses) {
    expect((await page.request.get(address, { maxRedirects: 0, headers: { Cookie } })).status(), address).toBeLessThan(500);
    await page.request.head(address, { maxRedirects: 0, headers: { Cookie } });
    await page.request.post(address, { maxRedirects: 0, headers: { Cookie }, form: { link: 'x.y' } });
    await page.request.get(`${address}${address.includes('?') ? '&' : '?'}link=x.y`, { maxRedirects: 0 });
  }
  expect(await askedTheDatabase()).toBe(0);
  // The counter does count: a person who is signed in asks the database.
  await signIn(page.context(), await addPerson('customer'));
  await page.request.get('/my-trips');
  expect(await askedTheDatabase()).toBeGreaterThan(0);
});

test('public pages stay quick for somebody with a session', async ({ page, context }) => {
  await signIn(context, await addPerson('customer'));
  for (const address of ['/', '/trips', '/trips/1', '/contact']) {
    await fallAsleep();
    const start = Date.now();
    expect((await page.goto(address))?.status(), address).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    // The browser fetches the links of the page ahead, which may wake the database. The page does not wait for it.
    expect(Date.now() - start, address).toBeLessThan(2_000);
  }
});

test('a person with a session waits on a page that says so, and arrives where they wanted', async ({ page, context }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setViewportSize({ width: 390, height: 800 });
  await signIn(context, await addPerson('customer', 'Lia Santos'));
  await fallAsleep();
  const answer = await page.goto('/account');
  expect(answer?.status()).toBe(503);
  expect(answer?.headers()['cache-control']).toContain('no-store');
  await expect(waiting(page)).toBeVisible();
  await expect(page).toHaveURL(`${sleepySite}/account`);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expect(page.getByRole('definition').filter({ hasText: 'Lia Santos' })).toBeVisible({ timeout: WAKE_TAKES + 4_000 });
  await expect(page).toHaveURL(`${sleepySite}/account`);
  expect(errors).toEqual([]);
});

test('a link inside an open page leads there too, after a quiet time', async ({ page, context }) => {
  await signIn(context, await addPerson('customer'));
  await page.goto('/account');
  await expect(page.getByLabel('Current password')).toBeVisible();
  await fallAsleep();
  await page.locator('a[href="/my-trips"]:visible').first().click();
  await expect(waiting(page)).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole('heading', { level: 1, name: 'My trips' })).toBeVisible({ timeout: WAKE_TAKES + 4_000 });
  await expect(page).toHaveURL(`${sleepySite}/my-trips`);
});

test('signing in after a quiet time takes longer, says so, and works at the first try', async ({ page }) => {
  const person = await addPerson('customer');
  await page.goto('/sign-in');
  await fallAsleep();
  await page.getByLabel('Email').fill(person.email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText('Still working.')).toBeVisible({ timeout: 5_000 });
  await expect(page).not.toHaveURL(/sign-in/, { timeout: WAKE_TAKES + 4_000 });
  const [row] = await query<{ total: number }>('SELECT count(*)::int AS total FROM sessions WHERE account_id = $1', [person.id]);
  expect(row?.total).toBe(1);
});

test('a link from an email waits as well', async ({ page }) => {
  await fallAsleep();
  // It has the seal of the app, and the database does not know it any more.
  const link = await newCode();
  expect((await page.goto(`/choose-password?link=${link}`))?.status()).toBe(503);
  await expect(waiting(page)).toBeHidden({ timeout: WAKE_TAKES + 4_000 });
  await expect(page).toHaveURL(`${sleepySite}/choose-password?link=${link}`);
});

test('a system that does not wake says so and offers another try', async ({ page, context }) => {
  await signIn(context, await addPerson('customer'));
  await page.route('**/ready', (route) => route.fulfill({ status: 503 }));
  await fallAsleep();
  await page.goto('/account');
  await expect(page.getByRole('alert').filter({ hasText: 'longer than it should' })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText('opens by itself')).toBeHidden();
  await page.unroute('**/ready');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { name: 'Your account' })).toBeVisible({ timeout: WAKE_TAKES + 4_000 });
});

test('a browser without scripts arrives as well', async ({ browser }) => {
  const context = await browser.newContext({ baseURL: sleepySite, javaScriptEnabled: false });
  await signIn(context, await addPerson('customer'));
  const page = await context.newPage();
  await fallAsleep();
  expect((await page.goto('/account'))?.status()).toBe(503);
  await expect(page.getByRole('heading', { name: 'Your account' })).toBeVisible({ timeout: 20_000 });
  await context.close();
});

test('the waiting page has no address of its own', async ({ page }) => {
  expect((await page.goto('/waking'))?.status()).toBe(404);
});
