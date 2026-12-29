import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NextRequest } from 'next/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { newCode } from '@/modules/identity/codes';
import { databaseSettings } from '@/platform/database-address';
import { SECRET_HEADER } from '@/platform/front-door';
import { sendMail } from '@/platform/mail';
import { hasSeal } from '@/platform/seal';
import { storage } from '@/platform/storage';
import { proxy } from '@/proxy';
import { uploadStatic } from '../../tools/upload-static';
import { startFakeAws, type FakeAws } from '../support/fake-aws';

let aws: FakeAws;
beforeAll(async () => {
  aws = await startFakeAws();
  Object.assign(process.env, aws.settings);
});
afterAll(() => aws.stop());
afterEach(() => {
  vi.unstubAllEnvs();
  aws.down.clear();
});

describe.each(['folder', 'bucket'])('files in a %s', (kind) => {
  const use = () => vi.stubEnv('FILE_BUCKET', kind === 'bucket' ? 'private-files' : '');
  const bytes = Uint8Array.from({ length: 70_000 }, (_, number) => number % 256);

  it('come back as they were, are replaced, and are gone when they are removed', async () => {
    use();
    expect(await storage.load('photo.png')).toBeNull();
    await storage.save('photo.png', bytes);
    expect(Buffer.from((await storage.load('photo.png')) ?? []).equals(bytes)).toBe(true);
    await storage.save('photo.png', Uint8Array.of(1, 2));
    expect(await storage.load('photo.png')).toEqual(Uint8Array.of(1, 2));
    await storage.save('empty', new Uint8Array());
    expect((await storage.load('empty'))?.length).toBe(0);
    await storage.remove('photo.png');
    expect(await storage.load('photo.png')).toBeNull();
    const moment = new Date(Date.now() + 5);
    await new Promise((done) => setTimeout(done, 30));
    await storage.save('newer', bytes);
    const older = await storage.olderThan(moment);
    expect(older).toContain('empty');
    expect(older).not.toContain('newer');
    expect(await storage.olderThan(new Date(0))).toEqual([]);
    // Removing twice is no error, because a job may run again.
    await storage.remove('photo.png');
    expect(aws.files.has('/private-files/empty')).toBe(kind === 'bucket');
  });
});

it('a bucket that refuses is an error, and never looks like a missing file', async () => {
  vi.stubEnv('FILE_BUCKET', 'private-files');
  aws.down.add('s3');
  await expect(storage.load('photo.png')).rejects.toThrow(/Denied/);
  await expect(storage.save('photo.png', Uint8Array.of(1))).rejects.toThrow(/Denied/);
  await expect(storage.remove('photo.png')).rejects.toThrow(/Denied/);
});

it('an email goes to one person, as plain text, from the sender of the agency', async () => {
  vi.stubEnv('MAIL_FROM', 'Islaya <hello@islaya.example>');
  await sendMail({ to: 'lia@islaya.example', subject: 'Kumusta, Señor', text: 'Ang biyahe mo, ₱1,000' });
  expect(aws.mails).toEqual([
    {
      FromEmailAddress: 'Islaya <hello@islaya.example>',
      Destination: { ToAddresses: ['lia@islaya.example'] },
      Content: {
        Simple: {
          Subject: { Data: 'Kumusta, Señor', Charset: 'UTF-8' },
          Body: { Text: { Data: 'Ang biyahe mo, ₱1,000', Charset: 'UTF-8' } },
        },
      },
    },
  ]);
  aws.down.add('ses');
  await expect(sendMail({ to: 'lia@islaya.example', subject: 'Hello', text: 'Hello' })).rejects.toThrow(
    'The mail service did not take the email. Its reason was AccessDeniedException.',
  );
});

describe('signing in to the database', () => {
  const address = 'postgres://islaya_app@db.example:5432/islaya';

  it('uses a new token each time, over a connection that checks the certificate', async () => {
    vi.stubEnv('DATABASE_SIGN_IN', 'iam');
    const { password, ...settings } = databaseSettings(address);
    expect(settings).toEqual({ host: 'db.example', port: 5432, user: 'islaya_app', database: 'islaya', ssl: true });
    if (typeof password !== 'function') throw new Error('The password has to be made for each connection.');
    const token = await password();
    expect(token).toMatch(/^db\.example:5432\/\?Action=connect&DBUser=islaya_app&/);
    expect(token).toContain('X-Amz-Expires=900');
    expect(aws.asked.filter((line) => line.includes('connect'))).toEqual([]);
  });

  it('refuses a way that does not exist', () => {
    vi.stubEnv('DATABASE_SIGN_IN', 'IAM ');
    expect(() => databaseSettings(address)).toThrow(/either password or iam/);
    vi.stubEnv('DATABASE_SIGN_IN', '');
    expect(databaseSettings(address)).toEqual({ connectionString: address });
  });
});

describe('the front door', () => {
  const name = '/tourism-aws/front-door';
  const knock = async (secret?: string, path = '/trips') =>
    (await proxy(new NextRequest(`https://islaya.example${path}`, { headers: secret === undefined ? {} : { [SECRET_HEADER]: secret } }))).status;

  it('is open where no secret is set, such as on this machine', async () => {
    expect(await knock()).toBe(200);
  });

  it('lets nobody in while the secret cannot be read, and then only who has it', async () => {
    vi.stubEnv('FRONT_DOOR_SECRET_NAME', name);
    await expect(knock('right-secret')).rejects.toThrow();
    aws.secrets.set(name, 'right-secret');
    aws.down.add('ssm');
    await expect(knock('right-secret')).rejects.toThrow();
    aws.down.clear();
    aws.asked.length = 0;
    for (const wrong of [undefined, '', 'right', 'right-secre', 'right-secret2', 'RIGHT-SECRET', 'wrong-secret']) {
      for (const path of ['/', '/trips', '/ready', '/files/documents/1', '/_next/image', '/staff/trips']) expect(await knock(wrong, path), `${wrong} ${path}`).toBe(403);
    }
    expect(await knock('right-secret')).toBe(200);
    // The secret is read once and not for every visitor.
    expect(aws.asked).toHaveLength(1);
  });
});

describe('the key of the seals', () => {
  const name = '/tourism-aws/seal';

  it('comes from AWS, and nothing is taken for real while it cannot be read', async () => {
    const elsewhere = await newCode();
    vi.stubEnv('SEAL_SECRET_NAME', name);
    await expect(hasSeal(elsewhere)).rejects.toThrow();
    aws.secrets.set(name, 'another-key');
    aws.asked.length = 0;
    expect([await hasSeal(elsewhere), await hasSeal(await newCode())]).toEqual([false, true]);
    // The key is read once and not for every visitor.
    expect(aws.asked).toHaveLength(1);
  });

  it('is needed where there is no AWS', async () => {
    vi.stubEnv('SEAL_SECRET', '');
    await expect(newCode()).rejects.toThrow(/SEAL_SECRET is not set/);
  });
});

it('only somebody who waits for a page is told when the database is awake', async () => {
  const ask = async (query: string, cookie?: string) =>
    (await proxy(new NextRequest(`https://islaya.example/ready${query}`, { headers: cookie ? { cookie } : {} }))).status;
  expect([await ask(''), await ask('?id=1'), await ask('', 'theme=dark')]).toEqual([404, 404, 404]);
  const code = await newCode();
  expect([await ask('', `__Host-islaya=${code}`), await ask('', `islaya=${code}`), await ask(`?link=${code}`)]).toEqual([204, 204, 204]);
  // Neither a made-up code nor a browser that is only known leads to the database.
  const madeUp = ['code', `${code}x`, code.replace('.', ''), `.${code}`, code.toUpperCase()];
  for (const wrong of madeUp) expect([await ask('', `islaya=${wrong}`), await ask(`?link=${wrong}`)], wrong).toEqual([404, 404]);
  expect(await ask('', `islaya-browser=${code}`)).toBe(404);
});

it('the timer hears of a job that failed, after the others ran', async () => {
  const { handler } = await import('@/jobs/handler');
  const logged = [vi.spyOn(console, 'log').mockImplementation(() => undefined), vi.spyOn(console, 'error').mockImplementation(() => undefined)];
  expect(Object.values(await handler()).every((result) => typeof result === 'number')).toBe(true);
  vi.stubEnv('FILE_BUCKET', 'private-files');
  aws.down.add('s3');
  await expect(handler()).rejects.toThrow(/At least one job failed/);
  expect(logged[0]?.mock.calls.at(-1)?.[0]).toContain('"renew the public pages":"failed","send waiting mails":0');
  vi.restoreAllMocks();
});

it('static files are uploaded with their types under their addresses', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'islaya-static-'));
  await mkdir(join(folder, '_next', 'static', 'chunks'), { recursive: true });
  await writeFile(join(folder, '_next', 'static', 'chunks', 'page.js'), 'let a;');
  await writeFile(join(folder, '_next', 'static', 'chunks', 'island.webp'), 'a photo');
  expect(await uploadStatic(folder, 'static-files')).toBe(2);
  expect(aws.types.get('/static-files/_next/static/chunks/island.webp')).toBe('image/webp');
  expect(aws.files.get('/static-files/_next/static/chunks/page.js')?.toString()).toBe('let a;');
  await writeFile(join(folder, 'notes.md'), 'private');
  await expect(uploadStatic(folder, 'static-files')).rejects.toThrow(/Which type is notes.md/);
  await rm(folder, { recursive: true });
});
