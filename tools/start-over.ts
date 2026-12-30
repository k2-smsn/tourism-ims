import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Client } from 'pg';
import { renewShowcase } from '@/modules/showcase/system';
import { closeDatabase } from '@/platform/database';
import { environment } from '@/platform/environment';
import { ageOfExamples, forgetNotes, noteStart, somebodySignedIn } from '@/platform/examples';
import { storage } from '@/platform/storage';
import { fillWithExamples } from './examples/fill';
import { addressFor, asOwner, databaseName, prepareTables } from './owner';
import { withClient } from './postgres';

// THE EXAMPLE DATA STARTS OVER
// The new data is made in a second database next to the one in use, and then takes its place in one step. Until that
// moment everybody works with the old one, and a failure leaves it as it was.

// Half an hour less than a day, because the timer is not exact to the second.
const DAY = 23.5 * 60 * 60_000;

export interface Passwords {
  testers: string;
  administrator: string;
}

// Runs some work with other settings, and puts the old ones back in any case.
async function withSettings<Result>(settings: Record<string, string>, work: () => Promise<Result>): Promise<Result> {
  const before = Object.fromEntries(Object.keys(settings).map((name) => [name, process.env[name]]));
  Object.assign(process.env, settings);
  await closeDatabase();
  try {
    return await work();
  } finally {
    await closeDatabase();
    for (const [name, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
}

// Fills the new database. Its files and emails go to a folder first, because the bucket belongs to the data in use.
async function fill(name: string, passwords: Passwords, folder: string): Promise<void> {
  const settings = { DATABASE_URL: addressFor(name), FILE_BUCKET: '', FILE_FOLDER: join(folder, 'files'), MAIL_FROM: '', MAIL_FOLDER: join(folder, 'mail') };
  await withSettings(settings, () => fillWithExamples(passwords.testers, passwords.administrator));
}

async function takeItsPlace(client: Client, current: string, next: string, old: string): Promise<void> {
  const [currentName, nextName, oldName] = [current, next, old].map((name) => client.escapeIdentifier(name));
  // It closes first and then sends everybody out, because a database in use cannot get another name.
  await client.query(`ALTER DATABASE ${currentName} WITH ALLOW_CONNECTIONS false`);
  try {
    await client.query('SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = ANY($1) AND pid <> pg_backend_pid()', [[current, next]]);
    await client.query('BEGIN');
    await client.query(`ALTER DATABASE ${currentName} RENAME TO ${oldName}`);
    await client.query(`ALTER DATABASE ${nextName} RENAME TO ${currentName}`);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    await client.query(`ALTER DATABASE ${currentName} WITH ALLOW_CONNECTIONS true`);
    throw error;
  }
}

export async function startOver(passwords: Passwords, startedAt = new Date()): Promise<boolean> {
  if (!environment.examplesStartOver) throw new Error('This website keeps its data. Only one with EXAMPLES_START_OVER set to yes starts over.');
  const current = databaseName();
  const [next, old] = [`${current}_next`, `${current}_old`];
  const folder = await mkdtemp(join(tmpdir(), 'islaya-examples-'));
  try {
    return await withClient(asOwner('postgres'), async (client) => {
      // One at a time. A second run would remove the database that the first one is filling.
      const { rows } = await client.query<{ mine: boolean }>('SELECT pg_try_advisory_lock(hashtextextended($1, 0)) AS mine', [`start over ${current}`]);
      if (!rows[0]?.mine) return false;
      // A run that was cut off can have left these.
      for (const name of [next, old]) await client.query(`DROP DATABASE IF EXISTS ${client.escapeIdentifier(name)} WITH (FORCE)`);
      await client.query(`CREATE DATABASE ${client.escapeIdentifier(next)}`);
      await prepareTables(next);
      await fill(next, passwords, folder);

      const files = join(folder, 'files');
      for (const key of await readdir(files)) if (key !== 'showcase.json') await storage.save(key, await readFile(join(files, key)));
      // Forgotten before the change of places. Whoever signs in from here on is noted again.
      await forgetNotes();
      await closeDatabase();
      await takeItsPlace(client, current, next, old);
      await client.query(`DROP DATABASE ${client.escapeIdentifier(old)} WITH (FORCE)`);

      await renewShowcase();
      await noteStart(startedAt);
      // Every file from before belonged to the old data, such as the photos that testers sent.
      for (const key of await storage.olderThan(startedAt)) await storage.remove(key);
      return true;
    });
  } finally {
    await closeDatabase();
    await rm(folder, { recursive: true, force: true });
  }
}

// Starts over when somebody signed in since the last time. Without testers it happens once a day, because the example
// trips are planned around the present day.
export async function startOverIfUsed(passwords: () => Promise<Passwords>, now = new Date()): Promise<string> {
  if (!(await somebodySignedIn()) && (await ageOfExamples(now)) < DAY) return 'Nobody signed in, so nothing has changed.';
  return (await startOver(await passwords(), now)) ? 'The example data started over.' : 'Another run is at work.';
}
