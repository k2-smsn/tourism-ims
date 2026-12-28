import { readdir } from 'node:fs/promises';
import { ROLES, type Role } from '../../src/modules/access/roles';
import { expect, signInAs, test } from './world';

// Who opens each page. Everybody else gets the page of a missing address.
const pages: Record<string, Role[]> = {
  '/account': [...ROLES],
  '/appointments': ['customer'],
  '/messages': [...ROLES],
  '/my-trips': ['customer'],
  '/staff/accounts': ['administrator'],
  '/staff/appointments': ['manager', 'travel_staff'],
  '/staff/audit': ['administrator', 'manager'],
  '/staff/bookings': ['manager', 'travel_staff'],
  // This page starts from a customer. The first one is part of the example data.
  '/staff/bookings/new?customer=1': ['travel_staff'],
  '/staff/customers': ['manager', 'travel_staff', 'accounting'],
  '/staff/departures': ['manager', 'travel_staff'],
  '/staff/employees': ['manager'],
  '/staff/guide': ['tour_guide'],
  '/staff/invoices': ['manager', 'travel_staff', 'accounting'],
  '/staff/leave': ['travel_staff', 'accounting', 'tour_guide'],
  '/staff/money-report': ['manager', 'accounting'],
  '/staff/orders': ['manager', 'travel_staff'],
  '/staff/payments': ['manager', 'accounting'],
  '/staff/permissions': ['administrator'],
  '/staff/quotations': ['manager', 'travel_staff'],
  '/staff/services': ['manager', 'travel_staff'],
  '/staff/settings': ['administrator'],
  '/staff/suppliers': ['manager', 'travel_staff'],
  '/staff/trip-report': ['manager'],
  '/staff/trips': ['manager', 'travel_staff'],
};
const publicPages = ['/', '/choose-password', '/contact', '/forgot-password', '/sign-in', '/sign-up', '/sign-up/finish', '/trips'];

test('every page is listed here', async () => {
  const files = await readdir('src/app', { recursive: true });
  const found = files
    .map((file) => `/${file.replaceAll('\\', '/')}`)
    // The waiting page stands in for other pages and has no address of its own.
    .filter((file) => file.endsWith('/page.tsx') && !file.includes('[...missing]') && file !== '/waking/page.tsx')
    // A page of one record needs a number, and has its own tests.
    .filter((file) => !file.includes('[id]'))
    .map((file) => file.replace(/\/page\.tsx$/, '').replace(/\/\([^)]+\)/g, '') || '/');
  const listed = Object.keys(pages).map((path) => path.replace(/\?.*/, ''));
  expect(found.sort()).toEqual([...listed, ...publicPages].sort());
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
    // The menu shows exactly the pages that open.
    await page.goto('/account');
    const links = await page.locator('aside nav a').evaluateAll((all) => all.map((link) => link.getAttribute('href') ?? ''));
    const own = Object.keys(pages).filter((path) => path !== '/account' && !path.includes('?') && pages[path]?.includes(role));
    // The first link is the name of the agency, which goes to the start page of the role.
    expect(links.slice(1).sort()).toEqual(['/account', ...own].sort());
  });
}
