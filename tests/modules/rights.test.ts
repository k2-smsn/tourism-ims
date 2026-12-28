import { readdir, readFile } from 'node:fs/promises';
import { sql } from 'drizzle-orm';
import { expect, it } from 'vitest';
import { database } from '@/platform/database';
import { addPerson, one, rows } from '../support/world';

// The app signs in with a role that can only do what its code does.
const RIGHTS = ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'];

async function rightsOf(role: string): Promise<Record<string, string[]>> {
  const found = await rows<{ name: string; rights: string[] }>(sql`
    SELECT t.tablename AS name, array(SELECT r FROM unnest(string_to_array(${RIGHTS.join(' ')}, ' ')) r WHERE has_table_privilege(${role}, 'public.' || t.tablename, r)) AS rights
    FROM pg_tables t WHERE t.schemaname = 'public'`);
  return Object.fromEntries(found.map(({ name, rights }) => [name, rights]));
}

// The tables that the code of the modules deletes from.
async function deletedTables(): Promise<string[]> {
  const files = (await readdir('src/modules', { recursive: true })).filter((file) => file.endsWith('.ts'));
  const code = (await Promise.all(files.map((file) => readFile(`src/modules/${file}`, 'utf8')))).join('\n');
  const names = new Set([...code.matchAll(/\.delete\((\w+)\)/g)].map(([, name]) => name));
  return [...names].map((name) => {
    const table = code.match(new RegExp(`const ${name} = pgTable\\(\\s*'(\\w+)'`))?.[1];
    if (!table) throw new Error(`The table of ${name} was not found.`);
    return table;
  });
}

it('the app reads and writes its tables, and deletes only where its code does', async () => {
  const { audit_entries: audit, applied_changes: applied, ...others } = await rightsOf('islaya_app');
  expect(audit).toEqual(['SELECT', 'INSERT']);
  expect(applied).toEqual([]);
  const deletes = Object.entries(others).filter(([, rights]) => rights.includes('DELETE')).map(([name]) => name);
  expect(deletes.sort()).toEqual((await deletedTables()).sort());
  for (const [name, rights] of Object.entries(others)) {
    expect(rights.filter((right) => right !== 'DELETE'), name).toEqual(['SELECT', 'INSERT', 'UPDATE']);
  }
  expect(Object.keys(others).length).toBeGreaterThan(25);
});

it('the app is an ordinary role that owns nothing', async () => {
  const role = await one(sql`SELECT rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls, rolconfig FROM pg_roles WHERE rolname = 'islaya_app'`);
  expect(role).toEqual({
    rolsuper: false, rolcreatedb: false, rolcreaterole: false, rolreplication: false, rolbypassrls: false,
    rolconfig: ['idle_session_timeout=60s', 'idle_in_transaction_session_timeout=60s'],
  });
  expect(await rows(sql`SELECT tablename FROM pg_tables WHERE tableowner = 'islaya_app'`)).toEqual([]);
  expect((await database().execute(sql`SELECT current_user AS who`)).rows).toEqual([{ who: 'islaya_app' }]);
});

it.each([
  sql`CREATE TABLE more (id int)`,
  sql`DROP TABLE accounts`,
  sql`ALTER TABLE audit_entries DISABLE TRIGGER USER`,
  sql`CREATE OR REPLACE FUNCTION refuse_audit_change() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN RETURN NEW; END'`,
  sql`DELETE FROM accounts`,
  sql`DELETE FROM bookings`,
  sql`SELECT * FROM applied_changes`,
  sql`SET ROLE islaya`,
])('the database refuses what the app never does', async (statement) => {
  await addPerson('customer');
  await expect(database().execute(statement)).rejects.toThrow();
});
