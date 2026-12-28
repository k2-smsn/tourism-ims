import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { Pool } from 'pg';

// Queries of a test run as the owner of the tables, because the app may not do everything that a test has to do.
let owner: Pool | undefined;

export async function rows<Row = Record<string, unknown>>(query: SQL): Promise<Row[]> {
  owner ??= new Pool({ connectionString: process.env.OWNER_DATABASE_URL, max: 3 });
  const { sql: text, params } = new PgDialect().sqlToQuery(query);
  return (await owner.query(text, params)).rows as Row[];
}

export async function closeOwner(): Promise<void> {
  await owner?.end();
  owner = undefined;
}
