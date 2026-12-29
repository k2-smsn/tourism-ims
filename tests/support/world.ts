import { mkdir, readdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { sql, type SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { permissionsOf, ROLES, type Actor, type Role } from '@/modules/access';
import { hashPassword } from '@/modules/identity/passwords';
import { clock } from '@/platform/clock';
import { Refusal } from '@/platform/refusal';
import type { Mail } from '@/platform/mail';
import { withClient } from '../../tools/postgres';
import { rows } from './owner';

export { rows };

// DATABASE

export async function one<Row = Record<string, unknown>>(query: SQL): Promise<Row> {
  const [row] = await rows<Row>(query);
  if (!row) throw new Error('The query found nothing.');
  return row;
}

let fingerprints: SQL | undefined;

// One fingerprint for the contents of every table, read in a single query.
async function snapshot(): Promise<Map<string, string>> {
  if (!fingerprints) {
    const tables = await rows<{ name: string }>(
      sql`SELECT tablename AS name FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename`,
    );
    fingerprints = sql.join(
      tables.map(
        ({ name }) =>
          sql`SELECT ${sql.raw(`'${name}'`)} AS name, coalesce(md5(string_agg(t::text, chr(10) ORDER BY t::text)), '') AS print FROM ${sql.identifier(name)} t`,
      ),
      sql` UNION ALL `,
    );
  }
  const prints = await rows<{ name: string; print: string }>(fingerprints);
  return new Map(prints.map(({ name, print }) => [name, print]));
}

export interface Outcome<Result> {
  // Names of the tables with any difference, in alphabetical order.
  changed: string[];
  // The message of the refusal, or null when the work was done.
  refusal: string | null;
  result: Result | undefined;
}

// Runs some work and reports every table that is different afterwards. An error that is not a refusal is a fault of
// the system and fails the test.
export async function outcomeOf<Result>(work: () => Promise<Result>): Promise<Outcome<Result>> {
  const before = await snapshot();
  let refusal: string | null = null;
  let result: Result | undefined;
  try {
    result = await work();
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    refusal = error.message;
  }
  const after = await snapshot();
  const changed = [...after.keys()].filter((name) => before.get(name) !== after.get(name)).sort();
  return { changed, refusal, result };
}

export async function refusalOf(work: () => Promise<unknown>): Promise<string> {
  try {
    await work();
  } catch (error) {
    if (error instanceof Refusal) return error.message;
    throw error;
  }
  throw new Error('This was expected to be refused, and it was allowed.');
}

// Runs some work while somebody else is in the middle of a change. The work has to wait for the change, and then decide
// with what it finds afterwards. Without a lock it decides too early, every time.
export async function whileChanging<Result>(statement: SQL, work: () => Promise<Result>): Promise<Outcome<Result>['refusal']> {
  const answered = await withClient(process.env.OWNER_DATABASE_URL ?? '', async (somebody) => {
    const { sql: text, params } = new PgDialect().sqlToQuery(statement);
    await somebody.query('BEGIN');
    await somebody.query(text, params);
    const started = Promise.allSettled([work()]);
    await new Promise((done) => setTimeout(done, 150));
    await somebody.query('COMMIT');
    return (await started)[0];
  });
  if (answered?.status !== 'rejected') return null;
  if (answered.reason instanceof Refusal) return answered.reason.message;
  throw answered.reason;
}

// Runs some work while the database refuses to save certain rows of a table.
export async function failFor(table: string, event: 'INSERT' | 'UPDATE', which: SQL, work: () => Promise<void>): Promise<void> {
  await rows(sql`CREATE FUNCTION fail_here() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN RAISE EXCEPTION ''This row cannot be saved.''; END'`);
  await rows(sql`CREATE TRIGGER fail_here BEFORE ${sql.raw(event)} ON ${sql.identifier(table)} FOR EACH ROW WHEN (${which}) EXECUTE FUNCTION fail_here()`);
  try {
    await work();
  } finally {
    await rows(sql`DROP FUNCTION fail_here CASCADE`);
  }
}

// PEOPLE

export const PASSWORD = 'Harbour2026';
const passwordHash = hashPassword(PASSWORD);
let people = 0;

export type TestPerson = Actor & { email: string; customerId: number };

export async function addPerson(role: Role, status: 'active' | 'invited' | 'inactive' = 'active'): Promise<TestPerson> {
  people += 1;
  const email = `${role}.${people}@islaya.example`;
  const name = `${role === 'customer' ? 'Casey' : 'Sam'} ${role.replace('_', ' ')}`;
  const hash = status === 'invited' ? null : await passwordHash;
  const { id } = await one<{ id: string }>(
    sql`INSERT INTO accounts (email, name, role, status, password_hash) VALUES (${email}, ${name}, ${role}, ${status}, ${hash}) RETURNING id`,
  );
  const accountId = Number(id);
  // Only a customer has a number in the list of customers.
  const customerId = role === 'customer' ? await addCustomerFor(accountId, name, email) : 0;
  return { accountId, customerId, name, role, address: '203.0.113.7', email, permissions: await permissionsOf(role) };
}

async function addCustomerFor(accountId: number, name: string, email: string): Promise<number> {
  const { id } = await one<{ id: string }>(sql`INSERT INTO customers (account_id, name, email) VALUES (${accountId}, ${name}, ${email}) RETURNING id`);
  return Number(id);
}

export type People = Record<Role, TestPerson>;

export async function addEveryRole(): Promise<People> {
  const entries = [];
  for (const role of ROLES) entries.push([role, await addPerson(role)] as const);
  return Object.fromEntries(entries) as People;
}

// MAIL

export async function mails(): Promise<Mail[]> {
  const folder = process.env.MAIL_FOLDER ?? '';
  await mkdir(folder, { recursive: true });
  const names = (await readdir(folder)).sort();
  return Promise.all(names.map(async (name) => JSON.parse(await readFile(join(folder, name), 'utf8')) as Mail));
}

export async function clearMails(): Promise<void> {
  await rm(process.env.MAIL_FOLDER ?? '', { recursive: true, force: true });
}

export function linkIn(mail: Mail | undefined): string {
  const code = mail?.text.match(/link=([\w.-]+)/)?.[1];
  if (!code) throw new Error('The email has no link.');
  return code;
}

// TIME

// Runs some work on another day and comes back.
export async function daysLater<Result>(days: number, work: () => Promise<Result>): Promise<Result> {
  const before = clock.now;
  const now = before().getTime();
  clock.now = () => new Date(now + days * 24 * 60 * 60 * 1000);
  try {
    return await work();
  } finally {
    clock.now = before;
  }
}
