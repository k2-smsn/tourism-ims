import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { addressOf, appRole, user, withClient } from '../../tools/postgres';
import { pack } from '../../tools/pack';
import { startFakeAws, type FakeAws } from '../support/fake-aws';
import { startFakeCloudFront } from '../support/fake-cloudfront';
import { startSleeper } from '../support/sleeper';
import { newCode } from '../../src/modules/identity/codes';
import { environment, packedSite as website, postgresPort, WAKE_TAKES } from './settings';
import { addPerson, expect, PASSWORD, query, signIn, test } from './world';

// Runs exactly what AWS gets, in a folder outside the repository, with only the settings that it has there.
const PORT = 3103;
const NAME = '/tourism-aws/front-door';
const SEAL_NAME = '/tourism-aws/seal';
const PHOTO = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==', 'base64');

test.describe.configure({ mode: 'serial' });
test.use({ baseURL: website });

let folder = '';
let aws: FakeAws;
let app: ChildProcess | undefined;
let front: { stop(): void } | undefined;
let settings: NodeJS.ProcessEnv;
let sleeper: Awaited<ReturnType<typeof startSleeper>> | undefined;
let log = '';

test.beforeAll(async () => {
  // Thousands of files are copied, which takes a slow computer more than the usual half minute.
  test.setTimeout(120_000);
  folder = await mkdtemp(join(tmpdir(), 'islaya-package-'));
  await pack(folder);
  aws = await startFakeAws();
  sleeper = await startSleeper({ port: 0, database: postgresPort, wakeTakes: WAKE_TAKES });
  aws.secrets.set(NAME, 'a-secret');
  aws.secrets.set(SEAL_NAME, environment.SEAL_SECRET);
  settings = {
    SystemRoot: process.env.SystemRoot,
    ...aws.settings,
    DATABASE_URL: addressOf(sleeper.port, 'browser', appRole),
    SITE_URL: website,
    FILE_BUCKET: 'private-files',
    MAIL_FROM: 'Islaya <hello@islaya.example>',
    FRONT_DOOR_SECRET_NAME: NAME,
    SEAL_SECRET_NAME: SEAL_NAME,
    VISITOR_ADDRESS_HEADER: 'x-visitor-address',
    NODE_ENV: 'production',
  };
  // The same name as in the script that AWS starts, because the app compares addresses with it.
  const HOSTNAME = (await readFile(join(folder, 'web', 'run.sh'), 'utf8')).match(/HOSTNAME=(\S+)/)?.[1] ?? '';
  app = spawn(process.execPath, ['server.js'], { cwd: join(folder, 'web'), env: { ...settings, PORT: String(PORT), HOSTNAME } });
  for (const stream of [app.stdout, app.stderr]) stream?.on('data', (text) => (log += text));
  front = await startFakeCloudFront({ port: 3102, app: PORT, files: join(folder, 'static'), secret: 'a-secret' });
  await expect(async () => expect((await fetch(`${website}/sign-in`)).status).toBe(200)).toPass({ timeout: 15_000 });
  // The first request wakes the database, so the other tests do not wait for it.
  expect((await fetch(`${website}/ready?link=${await newCode()}`)).status).toBe(204);
});

test.afterAll(async () => {
  front?.stop();
  if (app) {
    const ended = new Promise((done) => app?.on('exit', done));
    app.kill();
    await ended;
  }
  await sleeper?.stop();
  await aws?.stop();
  await rm(folder, { recursive: true, force: true });
});

test('the package holds no settings, no notes and nothing for one kind of computer', async () => {
  expect((await readdir(folder)).sort()).toEqual(['examples', 'jobs', 'static', 'web']);
  expect((await readdir(join(folder, 'web'))).sort()).toEqual(['.next', 'node_modules', 'package.json', 'run.sh', 'server.js']);
  expect(await readdir(join(folder, 'jobs'))).toEqual(['index.cjs']);
  expect((await readdir(join(folder, 'examples'))).sort()).toEqual(['db', 'tools']);
  const everything = await readdir(folder, { recursive: true });
  const links = await readdir(folder, { recursive: true, withFileTypes: true });
  expect(links.filter((entry) => entry.isSymbolicLink()).map(({ name }) => name)).toEqual([]);
  expect(everything.filter((name) => /\.(node|dll|exe|env|md|tfvars|tfstate)$|\.env/i.test(name))).toEqual([]);
  expect(await readFile(join(folder, 'web', 'run.sh'), 'utf8')).not.toContain('\r');
});

test('the address of the app itself is closed, whatever is asked', async () => {
  for (const path of ['/', '/trips', '/sign-in', '/ready', '/files/documents/1', '/_next/image?url=%2Ficon.svg&w=64&q=75']) {
    const answer = await fetch(`http://127.0.0.1:${PORT}${path}`, { headers: { 'x-visitor-address': '198.51.100.1', 'x-front-door': 'a-guess' } });
    expect(answer.status, path).toBe(403);
  }
  expect((await fetch(`http://127.0.0.1:${PORT}/sign-in`, { method: 'POST', body: 'x' })).status).toBe(403);
});

test('a visitor cannot make up an address or the name of the website', async ({ page }) => {
  const customer = await addPerson('customer');
  await page.setExtraHTTPHeaders({ 'x-visitor-address': '198.51.100.1', 'x-forwarded-host': 'elsewhere.example' });
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(customer.email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'My trips' })).toBeVisible();
  await expect(page).toHaveURL(`${website}/my-trips`);
  expect(await query('SELECT address FROM audit_entries WHERE account_id = $1', [customer.id])).toEqual([{ address: '203.0.113.7' }]);
});

test('the waiting page stands in behind the front door as well', async ({ page, context }) => {
  // This page has no address of its own, so the app has to show another one in its place.
  expect((await page.goto('/waking'))?.status()).toBe(404);
  await expect(page.getByRole('heading', { name: 'There is nothing here' })).toBeVisible();

  const customer = await signIn(context, await addPerson('customer', 'Lia Santos'));
  sleeper?.sleep();
  const answer = await page.goto('/account');
  expect(answer?.status()).toBe(503);
  expect(answer?.headers()['content-type']).toContain('text/html');
  await expect(page.getByRole('heading', { name: 'Getting things ready' })).toBeVisible();
  await expect(page.getByText(customer.email).first()).toBeVisible({ timeout: WAKE_TAKES + 6_000 });
  await expect(page).toHaveURL(`${website}/account`);
});

test('a customer signs in, books and sends a photo of the payment', async ({ page }) => {
  await page.goto('/trips');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  expect(aws.files.has('/private-files/showcase.json')).toBe(true);

  const customer = await addPerson('customer', 'Nina Valdez');
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(customer.email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'My trips' })).toBeVisible();
  const [entry] = await query<{ address: string }>('SELECT address FROM audit_entries WHERE account_id = $1 ORDER BY id DESC LIMIT 1', [customer.id]);
  expect(entry?.address).toBe('203.0.113.7');

  const [trip] = await query<{ id: string }>("SELECT id FROM services WHERE kind = 'any_date' AND published ORDER BY id LIMIT 1");
  await page.goto(`/trips/${trip?.id}/book`);
  await page.getByLabel('First day').fill(new Date(Date.now() + 60 * 86_400_000).toISOString().slice(0, 10));
  await page.getByRole('button', { name: 'Keep these seats' }).click();
  await expect(page).toHaveURL(/\/my-trips\/\d+/);
  const before = aws.files.size;
  await page.getByRole('button', { name: 'Send a payment' }).click();
  await page.getByLabel('Reference number').fill(`REF ${customer.id}`);
  await page.getByLabel('Photo or PDF of the receipt').setInputFiles({ name: 'receipt.png', mimeType: 'image/png', buffer: PHOTO });
  await page.getByRole('button', { name: 'Send the receipt' }).click();
  await expect.poll(() => aws.files.size).toBe(before + 1);
  expect([...aws.files.values()].some((file) => file.equals(PHOTO))).toBe(true);
  expect(log).not.toMatch(/Error/);
});

// Calls the handler of a package like Lambda does, in a process of its own.
async function callHandler(file: string, env: NodeJS.ProcessEnv): Promise<string> {
  const program = 'import(process.argv[1]).then((all) => (all.handler ?? all.default.handler)()).then(() => process.exit(0), (error) => { console.error(error); process.exit(1); })';
  const child = spawn(process.execPath, ['-e', program, pathToFileURL(join(folder, file)).href], { cwd: folder, env });
  let said = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (text) => (said += text));
  expect(await new Promise((done) => child.on('exit', done)), said).toBe(0);
  return said;
}

test('the timer lets the example data start over from its own package', async () => {
  // A whole database is made, with the passwords of eleven people.
  test.setTimeout(120_000);
  const name = 'packed_examples';
  const server = addressOf(postgresPort, 'postgres');
  await withClient(server, async (client) => {
    await client.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await client.query(`CREATE DATABASE ${name}`);
  });
  aws.secrets.set('/tourism-aws/testers', 'Everybody2026');
  aws.secrets.set('/tourism-aws/administrator', 'OnlyOne2026');
  const env = {
    ...settings,
    TEMP: process.env.TEMP,
    DATABASE_URL: addressOf(postgresPort, name, appRole),
    DATABASE_OWNER: user,
    FILE_BUCKET: 'example-files',
    EXAMPLES_START_OVER: 'yes',
    TESTERS_PASSWORD_NAME: '/tourism-aws/testers',
    ADMINISTRATOR_PASSWORD_NAME: '/tourism-aws/administrator',
  };
  try {
    const mails = aws.mails.length;
    expect(await callHandler('examples/tools/index.mjs', env)).toContain('The example data started over.');
    expect(await callHandler('examples/tools/index.mjs', env)).toContain('Nobody signed in');
    const { rows } = await withClient(addressOf(postgresPort, name), (client) => client.query('SELECT count(*)::int AS people FROM accounts'));
    expect(rows).toEqual([{ people: 11 }]);
    expect(aws.files.has('/example-files/showcase.json')).toBe(true);
    // The example people have made-up addresses, so nothing may be sent to them.
    expect(aws.mails.length).toBe(mails);
  } finally {
    await withClient(server, (client) => client.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`));
  }
});

test('the timer runs the jobs from their own package', async () => {
  const said = await callHandler('jobs/index.cjs', settings);
  expect(JSON.parse(said.trim().split('\n').at(-1) ?? '')).toMatchObject({ 'renew the public pages': expect.any(Number), 'send waiting mails': expect.any(Number) });
});
