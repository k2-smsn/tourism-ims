import type { Page } from '@playwright/test';
import { expect, signInAs, test } from './world';

// A server that answers a few requests at the same moment must not be filled by one person who opens one page.
function requestsOf(page: Page): string[] {
  const asked: string[] = [];
  page.on('request', (request) => {
    const { pathname } = new URL(request.url());
    if (!pathname.startsWith('/_next/static/')) asked.push(pathname);
  });
  return asked;
}

test('opening a page asks for that page only', async ({ page, context }) => {
  const asked = requestsOf(page);
  for (const path of ['/', '/trips', '/contact', '/sign-in']) {
    asked.length = 0;
    await page.goto(path, { waitUntil: 'networkidle' });
    expect(asked.filter((name) => name !== '/icon.svg'), path).toEqual([path]);
  }
  await signInAs(context, 'manager');
  for (const path of ['/staff/trips', '/staff/bookings', '/messages']) {
    asked.length = 0;
    await page.goto(path, { waitUntil: 'networkidle' });
    expect(asked.filter((name) => name !== '/icon.svg'), path).toEqual([path]);
  }
});

for (const way of ['mouse', 'keyboard']) {
  test(`a link fetches its page ahead when somebody is about to open it with the ${way}`, async ({ page }) => {
    const asked = requestsOf(page);
    await page.goto('/trips', { waitUntil: 'networkidle' });
    const link = page.locator('main a[href^="/trips/"]').first();
    const path = await link.getAttribute('href');
    asked.length = 0;
    await (way === 'mouse' ? link.hover() : link.focus());
    await expect.poll(() => [...new Set(asked)]).toEqual([path]);
    await (way === 'mouse' ? link.click() : page.keyboard.press('Enter'));
    await expect(page).toHaveURL(new RegExp(`${path}$`));
  });
}
