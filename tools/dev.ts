import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { appendFile, copyFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { applyChanges, startPostgres, withClient } from './postgres';

// Starts the local database, brings it up to date, and starts the app.
if (!existsSync('.env')) await copyFile('.env.example', '.env');
process.loadEnvFile('.env');
if (!process.env.SEAL_SECRET) {
  await appendFile('.env', `\n# Marks the sessions and links that this app gave out.\nSEAL_SECRET=${randomBytes(32).toString('base64url')}\n`);
  process.loadEnvFile('.env');
}
const address = new URL(process.env.DATABASE_URL ?? '');
const name = address.pathname.slice(1);
const home = new URL(address);
home.pathname = '/postgres';

// A window that was closed can leave the database running. It is used again then.
const running = await withClient(home.href, async () => true).catch(() => false);
const server = running ? null : await startPostgres('.local/postgres', Number(address.port));

await withClient(home.href, async (client) => {
  const { rowCount } = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
  if (!rowCount) await client.query(`CREATE DATABASE "${name}"`);
});
for (const change of await applyChanges(address.href)) console.log(`Applied ${change}`);

const app = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'dev', ...process.argv.slice(2)], { stdio: 'inherit' });
app.on('exit', () => void Promise.resolve(server?.stop()).then(() => process.exit()));
process.on('SIGINT', () => app.kill());
