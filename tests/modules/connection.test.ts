import { inspect } from 'node:util';
import { sql } from 'drizzle-orm';
import { expect, it, vi } from 'vitest';
import { change, database, isDuplicate } from '@/platform/database';
import { rows } from '../support/world';

// A database that restarts, fails over or goes to sleep closes the connections that the app still holds.
it('works again after the database closed every connection', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const open = () => Promise.all([1, 2, 3].map(() => database().execute(sql`SELECT pg_sleep(0.05)`)));
  await open();
  const cut = await change((tx) =>
    tx.execute(sql`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid()`),
  );
  expect(cut.rows.length).toBeGreaterThan(1);
  await vi.waitFor(() => expect(logged).toHaveBeenCalledTimes(cut.rows.length));
  await open();
  expect(await rows(sql`SELECT 1 AS alive`)).toEqual([{ alive: 1 }]);
  expect(logged.mock.calls.every((words) => words.length === 1 && typeof words[0] === 'string' && !words[0].includes('password'))).toBe(true);
  logged.mockRestore();
});

it('never repeats the values of a change that failed', async () => {
  const failing = async (statement: ReturnType<typeof sql>) => {
    try {
      await change((tx) => tx.execute(statement));
    } catch (error) {
      return error;
    }
    throw new Error('This was expected to fail.');
  };
  const add = (email: string, role: string) => sql`INSERT INTO accounts (email, name, role, status) VALUES (${email}, ${'P7654321'}, ${role}, 'invited')`;
  const refused = await failing(add('one@islaya.example', 'king'));
  expect(inspect(refused, { depth: 9 })).toMatch(/violates check constraint/);
  expect(inspect(refused, { depth: 9 })).not.toMatch(/one@islaya|king|P7654321/);
  await change((tx) => tx.execute(add('two@islaya.example', 'manager')));
  const twice = await failing(add('two@islaya.example', 'manager'));
  expect(isDuplicate(twice)).toBe(true);
  expect(inspect(twice, { depth: 9 })).not.toMatch(/two@islaya/);
});
