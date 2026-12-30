import { inspect } from 'node:util';
import { eq, sql } from 'drizzle-orm';
import { pgTable, text } from 'drizzle-orm/pg-core';
import { expect, it, vi } from 'vitest';
import { answersWithin, change, closeDatabase, database, type Duplicates } from '@/platform/database';
import { startSleeper } from '../support/sleeper';
import { rows } from '../support/world';

const ofTheApp = sql`datname = current_database() AND usename = 'islaya_app'`;

// A database that restarts, fails over or goes to sleep closes the connections that the app still holds.
it('works again after the database closed every connection', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const open = () => Promise.all([1, 2, 3].map(() => database().execute(sql`SELECT pg_sleep(0.05)`)));
  await open();
  const cut = await rows(sql`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE ${ofTheApp}`);
  expect(cut.length).toBeGreaterThan(1);
  await vi.waitFor(() => expect(logged).toHaveBeenCalledTimes(cut.length));
  await open();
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
  expect(inspect(twice, { depth: 9 })).toMatch(/duplicate key/);
  expect(inspect(await failing(sql`SELECT ${'P7654321'}::int`), { depth: 9 })).not.toMatch(/P7654321/);
  expect(inspect(twice, { depth: 9 })).not.toMatch(/two@islaya/);
});

it('says what is there already only for the rule that was broken', async () => {
  const twice = (table: string, duplicates: Duplicates) => change(async (tx) => {
    for (const name of ['One', 'Two']) await tx.execute(sql`INSERT INTO ${sql.identifier(table)} (name, email) VALUES (${name}, 'twice@islaya.example')`);
  }, duplicates);
  const message: [string, string] = ['Somebody has this email.', 'email'];
  await expect(twice('customers', { customers_email_key: message })).rejects.toMatchObject({ name: 'Refusal', message: message[0], field: message[1] });
  // Any other rule is a fault of the system. A wrong message would send a person the wrong way.
  for (const duplicates of [{}, { suppliers_one_name: message }] as Duplicates[]) {
    await expect(twice('customers', duplicates)).rejects.toThrow(/customers_email_key/);
  }
});

it('never repeats the values of a question that failed', async () => {
  const from = database();
  const table = pgTable('accounts', { email: text().notNull(), missing: text() });
  for (const work of [
    () => from.execute(sql`SELECT ${'P7654321'}::int`),
    () => from.select().from(table).where(eq(table.email, 'P7654321')),
  ]) {
    const error = await work().then(() => 'It did not fail.', (reason: unknown) => reason);
    expect(inspect(error, { depth: 9 })).toMatch(/The query was: select/i);
    expect(inspect(error, { depth: 9 })).not.toMatch(/P7654321/);
  }
});

// A server that runs no code between two requests does not see that its connection was closed.
it('starts with a new connection after it was paused for a while', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  await Promise.all([1, 2].map(() => database().execute(sql`SELECT pg_sleep(0.1)`)));
  // The database closes the connections while this process stands still.
  const cutting = rows<{ total: string }>(sql`SELECT pg_sleep(0.1), (SELECT count(pg_terminate_backend(pid)) FROM pg_stat_activity WHERE ${ofTheApp}) AS total`);
  await new Promise((done) => setTimeout(done, 20));
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 400);
  vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 60_000);
  expect((await database().execute(sql`SELECT 1 AS alive`)).rows).toEqual([{ alive: 1 }]);
  expect(Number((await cutting)[0]?.total)).toBeGreaterThan(0);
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
    expect(await Promise.all([answersWithin(5_000), answersWithin(5_000), database().execute(sql`SELECT 1`).then(() => 'served')])).toEqual([true, true, 'served']);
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
