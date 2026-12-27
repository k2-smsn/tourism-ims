import { readdir } from 'node:fs/promises';
import { ROLES, type Role } from '../../src/modules/access/roles';
import { expect, signInAs, test } from './world';

// Who opens each page. Everybody else gets the page of a missing address.
const pages: Record<string, Role[]> = {
  '/account': [...ROLES],
  '/staff/accounts': ['administrator'],
  '/staff/audit': ['administrator', 'manager'],
  '/staff/customers': ['manager', 'travel_staff', 'accounting'],
  '/staff/departures': ['manager', 'travel_staff'],
  '/staff/employees': ['manager'],
  '/staff/guide': ['tour_guide'],
  '/staff/leave': ['travel_staff', 'accounting', 'tour_guide'],
  '/staff/permissions': ['administrator'],
  '/staff/services': ['manager', 'travel_staff'],
  '/staff/settings': ['administrator'],
};
const publicPages = ['/', '/choose-password', '/contact', '/forgot-password', '/sign-in', '/sign-up', '/sign-up/finish', '/trips'];

test('every page is listed here', async () => {
  const files = await readdir('src/app', { recursive: true });
  const found = files
    .map((file) => `/${file.replaceAll('\\', '/')}`)
    .filter((file) => file.endsWith('/page.tsx') && !file.includes('[...missing]'))
    // A page of one record needs a number, and has its own tests.
    .filter((file) => !file.includes('[id]'))
    .map((file) => file.replace(/\/page\.tsx$/, '').replace(/\/\([^)]+\)/g, '') || '/');
  expect(found.sort()).toEqual([...Object.keys(pages), ...publicPages].sort());
});

test('a visitor is asked to sign in', async ({ page }) => {
  for (const path of Object.keys(pages)) {
    await page.goto(path);
    await expect(page, path).toHaveURL(/\/sign-in$/);
  }
});

test('public pages open without an account', async ({ page }) => {
  for (const path of publicPages) expect((await page.goto(path))?.status(), path).toBe(200);
});

for (const role of ROLES) {
  test(`${role} opens the pages of the job and no other`, async ({ page, context }) => {
    await signInAs(context, role);
    for (const [path, roles] of Object.entries(pages)) {
      const answer = await page.goto(path);
      expect(answer?.status(), path).toBe(roles.includes(role) ? 200 : 404);
      if (!roles.includes(role)) await expect(page.getByRole('heading', { name: 'There is nothing here' })).toBeVisible();
    }
    // The menu shows exactly the staff pages that open.
    await page.goto('/account');
    const links = await page.locator('aside nav a').evaluateAll((all) => all.map((link) => link.getAttribute('href') ?? ''));
    const staffPages = Object.keys(pages).filter((path) => path.startsWith('/staff') && pages[path]?.includes(role));
    expect(links.filter((href) => staffPages.includes(href)).sort()).toEqual(expect.arrayContaining(staffPages));
    expect(links.every((href) => ['/account', '/'].includes(href) || staffPages.includes(href))).toBe(true);
  });
}
