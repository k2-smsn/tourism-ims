import { inspect } from 'node:util';
import { sql } from 'drizzle-orm';
import { expect, it, vi } from 'vitest';
import { answersWithin, change, closeDatabase, database, isDuplicate } from '@/platform/database';
import { startSleeper } from '../support/sleeper';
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

// A server that runs no code between two requests does not see that its connection was closed.
it('starts with a new connection after it was paused for a while', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  await rows(sql`SELECT 1`);
  const others = sql`pid <> pg_backend_pid() AND datname = current_database()`;
  await Promise.all([rows(sql`SELECT pg_sleep(0.1)`), rows(sql`SELECT pg_sleep(0.1)`)]);
  // The database closes the connections while this process stands still.
  const cutting = rows(sql`SELECT pg_sleep(0.1), (SELECT count(pg_terminate_backend(pid)) FROM pg_stat_activity WHERE ${others})`);
  await new Promise((done) => setTimeout(done, 20));
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 400);
  vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 60_000);
  expect(await rows(sql`SELECT 1 AS alive`)).toEqual([{ alive: 1 }]);
  await cutting;
  vi.restoreAllMocks();
  logged.mockRestore();
});

it('says whether the database is awake, and wakes it by asking', async () => {
  const address = new URL(process.env.DATABASE_URL ?? '');
  const sleeper = await startSleeper({ port: 0, database: Number(address.port), wakeTakes: 600 });
  const real = process.env.DATABASE_URL;
  await closeDatabase();
  address.port = String(sleeper.port);
  process.env.DATABASE_URL = address.href;
  try {
    const start = performance.now();
    expect(await answersWithin(100)).toBe(false);
    expect(performance.now() - start).toBeLessThan(300);
    // Everybody who comes while it wakes is served, and it is woken once.
    expect(await Promise.all([answersWithin(5_000), answersWithin(5_000), rows(sql`SELECT 1 AS alive`)])).toEqual([true, true, [{ alive: 1 }]]);
    expect(await answersWithin(100)).toBe(true);
    await closeDatabase();
    address.port = '1';
    process.env.DATABASE_URL = address.href;
    expect(await answersWithin(3_000)).toBe(false);
  } finally {
    await closeDatabase();
    process.env.DATABASE_URL = real;
    await sleeper.stop();
  }
});
