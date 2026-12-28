import { spawn } from 'node:child_process';
import { cp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { addressOf, applyChanges, appRole, password, prepareAppRole, startPostgres, withClient } from '../../tools/postgres';
import { startSleeper } from '../support/sleeper';
import { environment, PASSWORD, postgresPort, sitePort, sleeperControl, sleeperPort, sleepyFiles, sleepySite, WAKE_TAKES } from './settings';

// Runs the built app the way it runs in production, on a new database with its own PostgreSQL.
const server = await startPostgres('.local/browser-postgres', postgresPort, ['-c', 'fsync=off']);
await withClient(addressOf(postgresPort, 'postgres'), async (client) => {
  await client.query('DROP DATABASE IF EXISTS browser WITH (FORCE)');
  await client.query('CREATE DATABASE browser');
});
await applyChanges(addressOf(postgresPort, 'browser'));
await prepareAppRole(addressOf(postgresPort, 'browser'), { password });
await rm(environment.MAIL_FOLDER, { recursive: true, force: true });
await rm(environment.FILE_FOLDER, { recursive: true, force: true });
await rm(sleepyFiles, { recursive: true, force: true });

// The pages are tested among example data, like a system that is already in use.
Object.assign(process.env, environment);
const { fillWithExamples } = await import('../../tools/examples/fill');
await fillWithExamples(PASSWORD);
const { closeDatabase } = await import('../../src/platform/database');
await closeDatabase();
await cp(environment.FILE_FOLDER, sleepyFiles, { recursive: true });

// The app has the same limited rights as on AWS.
const asApp = (port: number) => ({ DATABASE_URL: addressOf(port, 'browser', appRole) });

// The build leaves out the files that a delivery network would serve.
await cp('.next/static', '.next/standalone/.next/static', { recursive: true });
const start = (port: string, settings: Record<string, string>) =>
  spawn(process.execPath, ['.next/standalone/server.js'], {
    env: { ...process.env, ...environment, ...settings, PORT: port, HOSTNAME: 'localhost', NODE_ENV: 'production' },
    stdio: 'inherit',
  });
const sleeper = await startSleeper({ port: sleeperPort, database: postgresPort, wakeTakes: WAKE_TAKES });
createServer((request, response) => {
  if (request.url === '/sleep') sleeper.sleep();
  response.end(String(sleeper.asked()));
}).listen(Number(new URL(sleeperControl).port), 'localhost');
const sleepy = start(new URL(sleepySite).port, { SITE_URL: sleepySite, FILE_FOLDER: sleepyFiles, ...asApp(sleeperPort) });
const app = start(String(sitePort), asApp(postgresPort));
const stop = () => {
  app.kill();
  sleepy.kill();
  void server.stop().then(() => process.exit());
};
app.on('exit', stop);
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
