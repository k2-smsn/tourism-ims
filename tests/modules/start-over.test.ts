import { readdir } from 'node:fs/promises';
import { sql } from 'drizzle-orm';
import { Client, Pool } from 'pg';
import { afterEach, beforeAll, expect, inject, it, vi } from 'vitest';
import { checkAuditTrail } from '@/modules/audit-trail';
import { findActor, signIn } from '@/modules/identity';
import { sendProof } from '@/modules/payment-proofs';
import { readShowcase } from '@/modules/showcase';
import { renewShowcase } from '@/modules/showcase/system';
import { closeDatabase, database } from '@/platform/database';
import { ageOfExamples, forgetNotes, noteSignIn, noteStart, somebodySignedIn } from '@/platform/examples';
import { storage } from '@/platform/storage';
import { asOwner, databaseName } from '../../tools/owner';
import { password, prepareAppRole, withClient } from '../../tools/postgres';
import { startOver, startOverIfUsed } from '../../tools/start-over';
import { closeOwner } from '../support/owner';
import { PHOTO } from '../support/shop';
import { one, rows } from '../support/world';

const HOUR = 3_600_000;
const passwords = { testers: 'Everybody2026', administrator: 'OnlyOne2026' };
const read = vi.fn(async () => passwords);
const visitor = { address: '203.0.113.50' };
const files = async () => (await readdir(process.env.FILE_FOLDER ?? '')).filter((name) => !name.startsWith('examples-') && name !== 'showcase.json');
const others = () => rows<{ name: string }>(sql`SELECT datname AS name FROM pg_database WHERE datname LIKE ${`${databaseName()}\\_%`}`);
const enter = (email: string, password: string) => signIn(visitor, { email, password });

// The connections of the test itself belong to the database that is replaced.
async function start(now = new Date()): Promise<string> {
  await closeOwner();
  return startOverIfUsed(read, now);
}

beforeAll(async () => {
  process.env.DATABASE_OWNER = 'islaya';
  process.env.EXAMPLES_START_OVER = 'yes';
  expect(await start()).toBe('The example data started over.');
});
afterEach(() => vi.restoreAllMocks());

it('undoes everything that testers did, and signs everybody out', async () => {
  const fresh = JSON.stringify(await readShowcase());
  const known = await files();
  const invoice = await one<{ id: string; email: string }>(sql`
    SELECT i.id, a.email FROM invoices i JOIN customers c ON c.id = i.customer_id JOIN accounts a ON a.id = c.account_id
    WHERE i.status = 'open' AND (SELECT sum(amount) FROM invoice_lines WHERE invoice_id = i.id) >
      100000 + (SELECT coalesce(sum(amount), 0) FROM payments WHERE invoice_id = i.id) ORDER BY i.id LIMIT 1`);
  const session = await enter(invoice.email, passwords.testers);
  const customer = await findActor(session, visitor.address);
  if (!customer) throw new Error('The example customer is missing.');
  await sendProof(customer, { invoiceId: invoice.id, amount: '100', reference: 'MINE 1', file: PHOTO });
  await rows(sql`UPDATE accounts SET password_hash = 'broken' WHERE email = 'marco@travelers.example'`);
  await rows(sql`UPDATE services SET summary = 'A tester wrote this.'`);
  await renewShowcase();
  expect(JSON.stringify(await readShowcase())).toContain('A tester wrote this.');
  expect((await files()).length).toBe(known.length + 1);
  const before = await files();

  await noteSignIn();
  expect(await start()).toBe('The example data started over.');

  // The copy is there already, so the first visitor does not wake the database to make it.
  expect(await storage.load('showcase.json')).not.toBeNull();
  expect(JSON.stringify(await readShowcase())).toBe(fresh);
  expect(await findActor(session, visitor.address)).toBeNull();
  expect(await rows(sql`SELECT 1 FROM payment_proofs WHERE reference = 'MINE 1'`)).toEqual([]);
  // The photos of before are gone, and each photo of the new data is there.
  const after = await files();
  expect(after.filter((name) => before.includes(name))).toEqual([]);
  const named = await rows<{ key: string }>(sql`SELECT file_key AS key FROM payment_proofs UNION ALL SELECT file_key FROM traveler_documents WHERE file_key IS NOT NULL`);
  expect(after.sort()).toEqual(named.map(({ key }) => key).sort());
  expect(await enter('marco@travelers.example', passwords.testers)).toBeTruthy();
  expect(await others()).toEqual([]);
});

it('gives the administrator a password that testers do not know', async () => {
  await expect(enter('admin@islaya.example', passwords.testers)).rejects.toThrow(/incorrect/);
  const admin = await findActor(await enter('admin@islaya.example', passwords.administrator), visitor.address);
  expect(admin?.role).toBe('administrator');
  await expect(enter('manager@islaya.example', passwords.administrator)).rejects.toThrow(/incorrect/);
});

it('leaves the app with its limited rights and a whole audit trail', async () => {
  await expect(database().execute(sql`DELETE FROM accounts`)).rejects.toThrow();
  expect((await database().execute(sql`SELECT current_user AS who`)).rows).toEqual([{ who: 'islaya_app' }]);
  const manager = await findActor(await enter('manager@islaya.example', passwords.testers), visitor.address);
  if (!manager) throw new Error('The example manager is missing.');
  expect(await checkAuditTrail(manager)).toBeNull();
});

it('does nothing, and does not wake the database, when nobody signed in', async () => {
  read.mockClear();
  expect(await somebodySignedIn()).toBe(false);
  const real = process.env.DATABASE_URL;
  await closeDatabase();
  process.env.DATABASE_URL = 'postgres://islaya_app@localhost:1/nothing';
  try {
    expect(await start()).toMatch(/nothing has changed/);
    expect(read).not.toHaveBeenCalled();
    // A sign-in, or a day, makes it try, and here it finds no database.
    await expect(start(new Date(Date.now() + 24 * HOUR))).rejects.toThrow();
    await noteSignIn();
    await expect(start()).rejects.toThrow();
    // What could not be undone is tried again an hour later.
    expect(await somebodySignedIn()).toBe(true);
  } finally {
    process.env.DATABASE_URL = real;
  }
});

it('knows its age', async () => {
  await noteStart(new Date(Date.now() - 5 * HOUR));
  expect(Math.round((await ageOfExamples(new Date())) / HOUR)).toBe(5);
  await storage.save('examples-started', new TextEncoder().encode('yesterday'));
  expect(await ageOfExamples(new Date())).toBe(Infinity);
  await storage.remove('examples-started');
  expect(await ageOfExamples(new Date())).toBe(Infinity);
});

it.each([
  ['the new data cannot be made', () => read.mockResolvedValueOnce({ testers: 'short', administrator: 'short' })],
  ['the files cannot be saved', () => {
    const save = storage.save.bind(storage);
    vi.spyOn(storage, 'save').mockImplementation(async (key, bytes) => {
      if (process.env.FILE_FOLDER?.includes('test-files')) throw new Error(`No space for ${key}.`);
      await save(key, bytes);
    });
  }],
  ['the notes cannot be removed', () => vi.spyOn(storage, 'remove').mockRejectedValueOnce(new Error('No connection.'))],
  ['the new data cannot take its place', () => {
    const query = Client.prototype.query as (...input: unknown[]) => unknown;
    vi.spyOn(Client.prototype, 'query').mockImplementation(function (this: Client, ...input: unknown[]) {
      if (/_next" RENAME/.test(String(input[0]))) return Promise.reject(new Error('Somebody is inside.'));
      return query.apply(this, input);
    } as never);
  }],
])('keeps the old data when %s, and works the next time', async (_, breakIt) => {
  await noteSignIn();
  await rows(sql`UPDATE accounts SET name = 'Still Here' WHERE email = 'theo@travelers.example'`);
  const known = await files();
  breakIt();
  await expect(start()).rejects.toThrow();
  vi.restoreAllMocks();
  expect(await one(sql`SELECT name FROM accounts WHERE email = 'theo@travelers.example'`)).toEqual({ name: 'Still Here' });
  expect(await files()).toEqual(expect.arrayContaining(known));
  expect(await enter('theo@travelers.example', passwords.testers)).toBeTruthy();
  // Nobody signs in again, and it is still tried again an hour later.
  expect(await start()).toBe('The example data started over.');
  expect(await one(sql`SELECT name FROM accounts WHERE email = 'theo@travelers.example'`)).toEqual({ name: 'Theo Navarro' });
  expect(await others()).toEqual([]);
});

it('repairs what a run left that was cut off between the two places', async () => {
  await closeDatabase();
  await closeOwner();
  const name = databaseName();
  await withClient(asOwner('postgres'), async (client) => {
    for (const left of ['_next', '_old']) await client.query(`CREATE DATABASE "${name}${left}"`);
    await client.query(`ALTER DATABASE "${name}" WITH ALLOW_CONNECTIONS false`);
  });
  await forgetNotes();
  await expect(enter('lia@travelers.example', passwords.testers)).rejects.toThrow();
  expect(await start()).toBe('The example data started over.');
  expect(await enter('lia@travelers.example', passwords.testers)).toBeTruthy();
  expect(await others()).toEqual([]);
});

it('goes on while testers work, and closes the website for less than two seconds', async () => {
  await noteSignIn();
  await rows(sql`UPDATE accounts SET name = 'At Work' WHERE email = 'theo@travelers.example'`);
  const tester = new Pool({ connectionString: process.env.DATABASE_URL, max: 3 });
  tester.on('error', () => undefined);
  const seen: { at: number; name: string | null }[] = [];
  let working = true;
  const work = (async () => {
    while (working) {
      const name = await tester.query("SELECT name FROM accounts WHERE email = 'theo@travelers.example'").then(({ rows: [row] }) => row.name as string, () => null);
      seen.push({ at: Date.now(), name });
      await new Promise((done) => setTimeout(done, 10));
    }
  })();
  try {
    expect(await start()).toBe('The example data started over.');
  } finally {
    working = false;
    await work;
    await tester.end();
  }
  // First only the old data, then only the new data, and never a table that is half filled.
  const names = seen.map(({ name }) => name).filter((name, index, all) => name !== null && name !== all.slice(0, index).findLast((before) => before !== null));
  expect(names).toEqual(['At Work', 'Theo Navarro']);
  const last = seen.findLast(({ name }) => name === 'At Work');
  const first = seen.find(({ name }) => name === 'Theo Navarro');
  expect((first?.at ?? Infinity) - (last?.at ?? 0)).toBeLessThan(2_000);
});

it('never touches a website that keeps its data', async () => {
  vi.stubEnv('EXAMPLES_START_OVER', '');
  await rows(sql`UPDATE accounts SET name = 'A Real Customer' WHERE email = 'theo@travelers.example'`);
  await expect(startOver(passwords)).rejects.toThrow(/keeps its data/);
  await expect(start(new Date(Date.now() + 24 * HOUR))).rejects.toThrow(/keeps its data/);
  vi.unstubAllEnvs();
  expect(await one(sql`SELECT name FROM accounts WHERE email = 'theo@travelers.example'`)).toEqual({ name: 'A Real Customer' });
});

it('gives rights in several databases at the same moment', async () => {
  const names = [1, 2, 3, 4, 5].map((number) => `${databaseName()}_rights${number}`);
  await withClient(asOwner('postgres'), async (client) => {
    for (const name of names) await client.query(`CREATE DATABASE "${name}" TEMPLATE "${inject('template')}"`);
    try {
      await Promise.all(names.map((name) => prepareAppRole(asOwner(name), { password })));
    } finally {
      for (const name of names) await client.query(`DROP DATABASE "${name}" WITH (FORCE)`);
    }
  });
});

it('is done by one run at a time', async () => {
  await closeOwner();
  const both = await Promise.all([startOver(passwords), startOver(passwords)]);
  expect(both.sort()).toEqual([false, true]);
  // Closing twice at the same moment is no error, because either run may be the last one.
  await database().execute(sql`SELECT 1`);
  await Promise.all([closeDatabase(), closeDatabase()]);
  expect(await enter('ines@travelers.example', passwords.testers)).toBeTruthy();
});

it('notes a sign-in only on a website for testers, and never holds it up', async () => {
  await forgetNotes();
  vi.stubEnv('EXAMPLES_START_OVER', '');
  await noteSignIn();
  expect(await somebodySignedIn()).toBe(false);
  vi.stubEnv('EXAMPLES_START_OVER', 'yes');
  const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(storage, 'save').mockRejectedValueOnce(new Error('No space.'));
  await noteSignIn();
  expect(logged).toHaveBeenCalledOnce();
  vi.unstubAllEnvs();
});
