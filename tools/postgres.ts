import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Client } from 'pg';

export const user = 'islaya';
export const password = 'islaya';

// Starts a PostgreSQL that belongs to this project and keeps its files inside the folder.
export async function startPostgres(folder: string, port: number, flags: string[] = []) {
  // Loaded only where a server is started, because the package watches the end of every process that loads it.
  const { default: EmbeddedPostgres } = await import('embedded-postgres');
  const server = new EmbeddedPostgres({
    databaseDir: folder,
    user,
    password,
    port,
    persistent: true,
    initdbFlags: ['--encoding=UTF8', '--locale=C'],
    postgresFlags: flags,
    onLog: () => {},
    onError: () => {},
  });
  if (!existsSync(join(folder, 'PG_VERSION'))) await server.initialise();
  await server.start();
  return server;
}

export function addressOf(port: number, name: string) {
  return `postgres://${user}:${password}@localhost:${port}/${name}`;
}

export async function withClient<Result>(address: string, work: (client: Client) => Promise<Result>) {
  const client = new Client({ connectionString: address });
  await client.connect();
  try {
    return await work(client);
  } finally {
    await client.end();
  }
}

const changesFolder = join(import.meta.dirname, '..', 'db', 'changes');

// Runs the files in `db/changes` that this database has not seen yet, in the order of their names.
export async function applyChanges(address: string): Promise<string[]> {
  return withClient(address, async (client) => {
    await client.query('CREATE TABLE IF NOT EXISTS applied_changes (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
    const { rows } = await client.query<{ name: string }>('SELECT name FROM applied_changes');
    const seen = new Set(rows.map((row) => row.name));
    const missing = (await readdir(changesFolder)).filter((name) => name.endsWith('.sql') && !seen.has(name)).sort();
    for (const name of missing) {
      const sql = await readFile(join(changesFolder, name), 'utf8');
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO applied_changes (name) VALUES ($1)', [name]);
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw new Error(`${name} failed`, { cause: error });
      }
    }
    return missing;
  });
}
