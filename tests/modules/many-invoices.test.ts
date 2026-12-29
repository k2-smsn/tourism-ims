import { sql } from 'drizzle-orm';
import { expect, it } from 'vitest';
import { moneyOpen } from '@/modules/billing';
import { addDays, today } from '@/platform/clock';
import { database } from '@/platform/database';
import { addPerson, rows } from '../support/world';

// PostgreSQL takes 65,535 values in one question, so asking with the number of each invoice would fail here.
const MANY = 70_000;

it('the open money is added up quickly for many years of invoices', async () => {
  const { customerId } = await addPerson('customer');
  await rows(sql`INSERT INTO invoices (customer_id, title, status, down_payment, first_due_on, balance_due_on)
    SELECT ${customerId}, 'Trip ' || n, (CASE WHEN n % 10 = 0 THEN 'cancelled' ELSE 'open' END)::invoice_status, 30, ${addDays(today(), -5)}, ${addDays(today(), 40)}
    FROM generate_series(1, ${MANY}::int) n`);
  // Each trip costs 100. Every second one paid the down payment, and every fourth says that more is on the way.
  await rows(sql`INSERT INTO invoice_lines (invoice_id, label, amount) SELECT id, part, 50 FROM invoices, unnest(ARRAY['Trip', 'Boat']) part`);
  await rows(sql`INSERT INTO payments (invoice_id, amount, source, reference, status, settled_at)
    SELECT id, 30, 'test', 'paid ' || id, 'settled', now() FROM invoices WHERE id % 2 = 0`);
  await rows(sql`INSERT INTO payments (invoice_id, amount, source, reference, status) SELECT id, 20, 'test', 'more ' || id, 'waiting' FROM invoices WHERE id % 4 = 0`);
  await rows(sql`INSERT INTO refunds (invoice_id, amount, reason) SELECT id, 30, 'Cancelled' FROM invoices WHERE status = 'cancelled'`);
  await rows(sql`ANALYZE`);

  const start = performance.now();
  const open = await moneyOpen(database());
  expect(performance.now() - start).toBeLessThan(5_000);
  // The numbers of the invoices start at 1, so the tenth ones are even. Of the open ones, 28,000 paid and 35,000 did not.
  expect(open).toEqual({ owed: 28_000 * 70 + 35_000 * 100, late: 35_000 * 100, waiting: 17_500 * 20, refunding: 7_000 * 30 });
});
