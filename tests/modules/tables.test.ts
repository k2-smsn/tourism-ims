import { readdir } from 'node:fs/promises';
import { sql } from 'drizzle-orm';
import { getTableConfig, type PgTable } from 'drizzle-orm/pg-core';
import { beforeAll, expect, it, vi } from 'vitest';
import { rows } from '../support/world';

// The tables are written down twice: in `db/changes` for PostgreSQL, and in the modules for the queries. TypeScript believes
// the second one, so a difference would only show when a query fails.

const described = vi.hoisted(() => [] as unknown[]);
vi.mock('drizzle-orm/pg-core', async (original) => {
  const real = await original<typeof import('drizzle-orm/pg-core')>();
  const pgTable = (...table: Parameters<typeof real.pgTable>) => {
    const made = real.pgTable(...table);
    described.push(made);
    return made;
  };
  return { ...real, pgTable };
});

interface Column {
  type: string;
  required: boolean;
  // PostgreSQL has a value for a row that comes without one.
  filled: boolean;
}

const tables = new Map<string, Record<string, Column>>();
const enums = new Map<string, readonly string[]>();
const owners: string[] = [];

beforeAll(async () => {
  // The setup of the tests loaded some modules already, and those were not listened to.
  vi.resetModules();
  described.length = 0;
  for (const name of await readdir(`${process.env.SOURCE_FOLDER ?? 'src'}/modules`)) await import(`@/modules/${name}/index.ts`);
  for (const table of described as PgTable[]) {
    const { name, columns } = getTableConfig(table);
    owners.push(name);
    tables.set(name, Object.fromEntries(columns.map((column) => {
      if (column.enumValues && 'enum' in column) enums.set(column.getSQLType(), column.enumValues);
      const filled = column.hasDefault || column.generatedIdentity !== undefined;
      return [column.name, { type: column.getSQLType(), required: column.notNull, filled }];
    })));
  }
});

it('every table has exactly one module that owns it', async () => {
  const real = await rows<{ name: string }>(sql`SELECT tablename AS name FROM pg_tables WHERE schemaname = 'public' AND tablename <> 'applied_changes'`);
  expect(owners.sort()).toEqual(real.map(({ name }) => name).sort());
});

it('the modules describe every column as it is', async () => {
  const real = await rows<{ table: string; column: string } & Column>(sql`
    SELECT c.relname AS table, a.attname AS column, format_type(a.atttypid, a.atttypmod) AS type, a.attnotnull AS required,
      (a.atthasdef OR a.attidentity <> '') AS filled
    FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND a.attnum > 0 AND NOT a.attisdropped AND c.relname <> 'applied_changes'`);
  const found: Record<string, Record<string, Column>> = {};
  for (const { table, column, ...rest } of real) (found[table] ??= {})[column] = rest;
  const shapes = (all: Record<string, Record<string, Column>>) =>
    Object.entries(all).flatMap(([table, columns]) => Object.entries(columns).map(([name, { type, required }]) => `${table}.${name} ${type}${required ? ' NOT NULL' : ''}`)).sort();
  const known = Object.fromEntries(tables);
  expect(shapes(known)).toEqual(shapes(found));
  // The code may always give a value that the table has a default for. It may not leave out any other.
  for (const [table, columns] of Object.entries(known)) {
    for (const [name, { filled }] of Object.entries(columns)) if (filled) expect(found[table]?.[name]?.filled, `${table}.${name}`).toBe(true);
  }
});

it('the modules know every value of a list', async () => {
  const real = await rows<{ name: string; values: string[] }>(sql`
    SELECT t.typname AS name, array_agg(e.enumlabel::text ORDER BY e.enumsortorder) AS values FROM pg_type t JOIN pg_enum e ON e.enumtypid = t.oid GROUP BY t.typname`);
  expect(Object.fromEntries(enums)).toEqual(Object.fromEntries(real.map(({ name, values }) => [name, values])));
});
