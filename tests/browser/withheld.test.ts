import type { Page } from '@playwright/test';
import { PERMISSIONS, type Permission } from '../../src/modules/access/permissions';
import { ROLES, type Role } from '../../src/modules/access/roles';
import { expect, query, signIn, test } from './world';

// The administrator can take each permission away from a role. A page then leaves something out, and never breaks. This
// changes what a whole role may do, so it runs after all other tests, and each role has one test.
test.setTimeout(120_000);

const idOf = async (text: string) => {
  const [row] = await query<{ id: string }>(text);
  if (!row) throw new Error(`The example data has nothing for: ${text}`);
  return row.id;
};
const first = (table: string) => idOf(`SELECT id FROM ${table} ORDER BY id LIMIT 1`);
const bookingOf = (email: string | null, status: string) =>
  idOf(`SELECT b.id FROM bookings b JOIN customers c ON c.id = b.customer_id WHERE c.email ${email ? `= '${email}'` : 'IS NULL'} AND b.status = '${status}' LIMIT 1`);

const LIA = 'lia@travelers.example';
const people: Partial<Record<Role, string>> = {
  manager: 'manager@islaya.example',
  travel_staff: 'planner@islaya.example',
  accounting: 'accounting@islaya.example',
  tour_guide: 'guide@islaya.example',
  customer: LIA,
};

async function pagesOf(role: Role): Promise<string[]> {
  const everybody = ['/account', '/messages'];
  const service = await idOf("SELECT id FROM services WHERE kind = 'scheduled' LIMIT 1");
  if (role === 'customer') {
    const quotation = await idOf(`SELECT q.id FROM quotations q JOIN customers c ON c.id = q.customer_id WHERE c.email = '${LIA}' LIMIT 1`);
    const trips = [await bookingOf(LIA, 'pending'), await bookingOf(LIA, 'confirmed')];
    return [...everybody, '/my-trips', '/appointments', ...trips.map((id) => `/my-trips/${id}`), `/my-trips/quotations/${quotation}`, `/trips/${service}/book`];
  }
  const customer = await idOf('SELECT id FROM customers WHERE account_id IS NULL AND email IS NULL LIMIT 1');
  return [
    ...everybody, '/staff/trips', `/staff/bookings?id=${await bookingOf(null, 'pending')}`, `/staff/bookings?id=${await bookingOf(LIA, 'confirmed')}`,
    `/staff/bookings/new?customer=${customer}`, `/staff/bookings/new?customer=${customer}&service=${service}`, `/staff/orders?id=${await first('service_orders')}`,
    '/staff/guide', `/staff/quotations?id=${await first('quotations')}`, `/staff/departures?id=${await first('departures')}`, `/staff/services?id=${service}`,
    '/staff/trip-report', '/staff/payments', `/staff/invoices?id=${await first('invoices')}`, '/staff/money-report', `/staff/customers?id=${customer}`,
    `/staff/appointments?id=${await first('appointments')}`, `/staff/suppliers?id=${await first('suppliers')}`, '/staff/employees', '/staff/leave', '/staff/audit',
  ];
}

async function without(role: Role, permission: Permission, work: () => Promise<void>): Promise<void> {
  await query('INSERT INTO withheld_permissions (role, permission) VALUES ($1, $2)', [role, permission]);
  try {
    await work();
  } finally {
    await query('DELETE FROM withheld_permissions WHERE role = $1 AND permission = $2', [role, permission]);
  }
}

// What stays on a page and what leaves it.
const details: Partial<Record<Role, (page: Page) => Promise<void>>> = {
  async customer(page) {
    const send = page.getByRole('button', { name: 'Send a payment' });
    await page.goto(`/my-trips/${await bookingOf(LIA, 'pending')}`);
    await expect(send).toBeVisible();
    await without('customer', 'payments.send', async () => {
      await page.reload();
      await expect(page.getByRole('heading', { name: 'Money' })).toBeVisible();
      await expect(send).toBeHidden();
      // The payments that were sent before are still shown.
      await page.goto(`/my-trips/${await bookingOf(LIA, 'confirmed')}`);
      await expect(page.getByRole('heading', { name: 'Payments' })).toBeVisible();
    });
  },
  async travel_staff(page) {
    await without('travel_staff', 'invoices.view', async () => {
      await page.goto(`/staff/bookings?id=${await bookingOf(null, 'pending')}`);
      await expect(page.getByRole('button', { name: 'Send a payment' })).toBeVisible();
    });
  },
};

for (const role of ROLES) {
  const email = people[role];
  // Nothing can be taken away from the administrator.
  if (!email) continue;
  test(`no page of the ${role} breaks without one of the permissions`, async ({ page, context }) => {
    await signIn(context, { id: Number(await idOf(`SELECT id FROM accounts WHERE email = '${email}'`)), name: '', email });
    const pages = await pagesOf(role);
    const open = async (what: string) => {
      const found = await Promise.all(
        pages.map(async (path) => {
          const answer = await page.request.get(path, { maxRedirects: 0 });
          // A part of a page can also break after the page has begun with a good status.
          const whole = !/Something went wrong|data-dgst/.test(await answer.text());
          return { path, status: answer.status(), whole };
        }),
      );
      const broken = found.filter(({ status, whole }) => !whole || (status !== 200 && status !== 404));
      return { open: found.filter(({ status }) => status === 200).length, broken: broken.map(({ path, status }) => `${path} ${what}: ${status}`) };
    };
    const usual = await open('with everything');
    expect(usual.broken).toEqual([]);
    const own = (Object.keys(PERMISSIONS) as Permission[]).filter((permission) => (PERMISSIONS[permission].roles as readonly Role[]).includes(role));
    const broken: string[] = [];
    let fewer = 0;
    for (const permission of own) {
      await without(role, permission, async () => {
        const now = await open(`without ${permission}`);
        broken.push(...now.broken);
        if (now.open < usual.open) fewer += 1;
      });
    }
    expect(broken).toEqual([]);
    // Taking a permission away has an effect here, so the pages above were really tried without it.
    expect(fewer).toBeGreaterThan(0);
    await details[role]?.(page);
  });
}
