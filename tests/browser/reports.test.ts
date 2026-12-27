import { expect, signInAs, test } from './world';

test('reports show their numbers, and the bars have a length @phone', async ({ page, context }) => {
  await signInAs(context, 'manager');
  await page.goto('/staff/money-report');
  // The example data has verified payments of this month.
  const bars = page.getByRole('region', { name: 'Money of each month' }).locator('rect');
  await expect(bars).toHaveCount(6);
  const widths = await bars.evaluateAll((all) => all.map((bar) => bar.getBoundingClientRect().width));
  expect(widths[0]).toBe(0);
  expect(widths[5]).toBeGreaterThan(100);
  await page.getByRole('link', { name: 'Last month' }).click();
  await expect(bars).toHaveCount(1);
  await page.goto('/staff/money-report?period=king');
  await expect(bars).toHaveCount(6);
  await page.goto('/staff/trip-report');
  await expect(page.getByRole('row', { name: /Four days in Siargao/ })).toBeVisible();
  // A wide table scrolls inside its panel, and the page does not.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
