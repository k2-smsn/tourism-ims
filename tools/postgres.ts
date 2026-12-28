import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Client, type ClientConfig } from 'pg';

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

export function addressOf(port: number, name: string, who = user) {
  return `postgres://${who}:${password}@localhost:${port}/${name}`;
}

type Target = string | ClientConfig;

export async function withClient<Result>(target: Target, work: (client: Client) => Promise<Result>) {
  const client = new Client(target);
  await client.connect();
  try {
    return await work(client);
  } finally {
    await client.end();
  }
}

const databaseFolder = join(import.meta.dirname, '..', 'db');
const changesFolder = join(databaseFolder, 'changes');

// Runs the files in `db/changes` that this database has not seen yet, in the order of their names.
export async function applyChanges(target: Target): Promise<string[]> {
  return withClient(target, async (client) => {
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

export const appRole = 'islaya_app';

// The same server and the same person, with another database.
function inDatabase(name: string, target: Target): Target {
  if (typeof target === 'string') {
    const address = new URL(target);
    address.pathname = `/${name}`;
    return address.href;
  }
  return target.connectionString ? { connectionString: String(inDatabase(name, target.connectionString)) } : { ...target, database: name };
}

// Makes the role that the app signs in with, and gives it its rights in this database. On AWS it signs in with a token
// and has no password.
export async function prepareAppRole(target: Target, signIn: { password: string } | 'iam'): Promise<void> {
  // A role belongs to the whole server, so two runs at the same moment take turns. A lock counts only inside one database,
  // so all of them ask for it in the same one.
  await withClient(inDatabase('postgres', target), async (client) => {
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended('islaya_app', 0))");
    const { rowCount } = await client.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [appRole]);
    if (!rowCount) await client.query(`CREATE ROLE ${appRole} LOGIN`);
    if (signIn === 'iam') await client.query(`GRANT rds_iam TO ${appRole}`);
    else await client.query(`ALTER ROLE ${appRole} PASSWORD ${client.escapeLiteral(signIn.password)}`);
    // A forgotten connection would keep the database awake, and one that stopped inside a change would also hold its
    // locks. Both are closed after a minute.
    await client.query(`ALTER ROLE ${appRole} SET idle_session_timeout = '60s'`);
    await client.query(`ALTER ROLE ${appRole} SET idle_in_transaction_session_timeout = '60s'`);
    await client.query('COMMIT');
  });
  const rights = await readFile(join(databaseFolder, 'rights.sql'), 'utf8');
  // Several statements in one query are saved together or not at all.
  await withClient(target, (client) => client.query(rights));
}
