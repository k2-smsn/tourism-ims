import type { Page } from '@playwright/test';
import { ROLES, type Role } from '../../src/modules/access/roles';
import { expect, query, signIn, site, test } from './world';

// People of the example data, because they have trips, orders and messages to click through.
const people: Record<Role, string> = {
  administrator: 'admin@islaya.example',
  manager: 'manager@islaya.example',
  travel_staff: 'planner@islaya.example',
  accounting: 'accounting@islaya.example',
  tour_guide: 'guide@islaya.example',
  customer: 'lia@travelers.example',
};
const MOST_ALIKE = 3;

// Two addresses are alike when they differ only in numbers and typed words.
const shapeOf = (path: string) => path.replace(/\/\d+/g, '/N').replace(/=[^&]*/g, '=');

// Things that are wrong on any page, whatever it shows.
async function faultsOf(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const faults: string[] = [];
    const nameOf = (element: Element) => `${element.textContent ?? ''}${element.getAttribute('aria-label') ?? ''}${element.querySelector('[aria-label]')?.getAttribute('aria-label') ?? ''}`.trim();
    if (document.querySelectorAll('h1').length !== 1) faults.push(`${document.querySelectorAll('h1').length} main headings`);
    if (document.documentElement.scrollWidth > window.innerWidth) faults.push('the page is wider than the screen');
    for (const element of document.querySelectorAll('a[href], button')) if (!nameOf(element)) faults.push(`no name: ${element.outerHTML.slice(0, 120)}`);
    for (const field of document.querySelectorAll<HTMLInputElement>('input:not([type=hidden]), select, textarea')) {
      if (!field.labels?.length && !field.getAttribute('aria-label')) faults.push(`no label: ${field.name}`);
    }
    const ids = [...document.querySelectorAll('[id]')].map((element) => element.id);
    for (const id of new Set(ids.filter((id, index) => ids.indexOf(id) !== index))) faults.push(`the id ${id} is used twice`);
    return faults;
  });
}

for (const role of [...ROLES, 'visitor'] as const) {
  test(`every link works for a ${role}`, async ({ page, context }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 390, height: 800 });
    if (role !== 'visitor') {
      const [row] = await query<{ id: string; name: string; email: string }>('SELECT id, name, email FROM accounts WHERE email = $1', [people[role]]);
      if (!row) throw new Error(`The example data has no ${role}.`);
      await signIn(context, { ...row, id: Number(row.id) });
    }
    const errors: string[] = [];
    page.on('console', (message) => message.type() === 'error' && errors.push(`${page.url()} ${message.text()}`));
    page.on('pageerror', (error) => errors.push(`${page.url()} ${error.message}`));

    const waiting = [role === 'visitor' ? '/' : '/account'];
    const seen = new Map<string, number>();
    const known = new Set(waiting);
    let visited = 0;
    for (let path = waiting.shift(); path; path = waiting.shift()) {
      const shape = shapeOf(path);
      seen.set(shape, (seen.get(shape) ?? 0) + 1);
      if ((seen.get(shape) ?? 0) > MOST_ALIKE) continue;
      visited += 1;
      if (path.startsWith('/files/')) {
        expect((await page.request.get(path)).status(), path).toBe(200);
        continue;
      }
      const answer = await page.goto(path);
      expect(answer?.status(), path).toBe(200);
      expect(await faultsOf(page), path).toEqual([]);
      const links = await page.locator('a[href]').evaluateAll((all) => all.map((link) => (link as HTMLAnchorElement).href));
      for (const link of links) {
        const { origin, pathname, search } = new URL(link);
        if (origin !== site || known.has(pathname + search)) continue;
        known.add(pathname + search);
        waiting.push(pathname + search);
      }
    }
    expect(errors).toEqual([]);
    expect(visited).toBeGreaterThan(3);
  });
}
