import { spawn } from 'node:child_process';
import { cp, rm } from 'node:fs/promises';
import { addressOf, applyChanges, startPostgres, withClient } from '../../tools/postgres';
import { environment, PASSWORD, postgresPort, sitePort } from './settings';

// Runs the built app the way it runs in production, on a new database with its own PostgreSQL.
const server = await startPostgres('.local/browser-postgres', postgresPort, ['-c', 'fsync=off']);
await withClient(addressOf(postgresPort, 'postgres'), async (client) => {
  await client.query('DROP DATABASE IF EXISTS browser WITH (FORCE)');
  await client.query('CREATE DATABASE browser');
});
await applyChanges(addressOf(postgresPort, 'browser'));
await rm(environment.MAIL_FOLDER, { recursive: true, force: true });
await rm(environment.FILE_FOLDER, { recursive: true, force: true });

// The pages are tested among example data, like a system that is already in use.
Object.assign(process.env, environment);
const { fillWithExamples } = await import('../../tools/examples/fill');
await fillWithExamples(PASSWORD);
const { closeDatabase } = await import('../../src/platform/database');
await closeDatabase();

// The build leaves out the files that a delivery network would serve.
await cp('.next/static', '.next/standalone/.next/static', { recursive: true });
const app = spawn(process.execPath, ['.next/standalone/server.js'], {
  env: { ...process.env, ...environment, PORT: String(sitePort), HOSTNAME: 'localhost', NODE_ENV: 'production' },
  stdio: 'inherit',
});
const stop = () => {
  app.kill();
  void server.stop().then(() => process.exit());
};
app.on('exit', stop);
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
