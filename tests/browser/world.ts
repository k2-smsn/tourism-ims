import { readdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test as base, type BrowserContext, type Page, type Request } from '@playwright/test';
import type { Client, QueryResultRow } from 'pg';
import { withClient } from '../../tools/postgres';
import type { Role } from '../../src/modules/access/roles';
import { hashOf, newCode } from '../../src/modules/identity/codes';
import { environment, packedSite, PASSWORD, site, sleepySite } from './settings';

export { PASSWORD, site };
// The hash of the password above, so the tests do not compute it for every person.
let passwordHash: Promise<string> | undefined;

export async function query<Row extends QueryResultRow>(text: string, values: unknown[] = []): Promise<Row[]> {
  return withClient(environment.DATABASE_URL, async (client: Client) => (await client.query<Row>(text, values)).rows);
}

// A trip that was added with a query is not in the copy that visitors see. Without a copy, the next visitor gets a new one.
export async function forgetShowcase(): Promise<void> {
  await rm(join(environment.FILE_FOLDER, 'showcase.json'), { force: true });
}

export interface Person {
  id: number;
  name: string;
  email: string;
}

export async function addPerson(role: Role, name = 'Sam Reyes', status = 'active'): Promise<Person> {
  passwordHash ??= import('../../src/modules/identity/passwords').then(({ hashPassword }) => hashPassword(PASSWORD));
  const email = `${role}.${crypto.randomUUID().slice(0, 8)}@islaya.example`;
  const [row] = await query<{ id: string }>(
    'INSERT INTO accounts (email, name, role, status, password_hash) VALUES ($1, $2, $3, $4, $5) RETURNING id',
    [email, name, role, status, status === 'invited' ? null : await passwordHash],
  );
  if (role === 'customer') await query('INSERT INTO customers (account_id, name, email) VALUES ($1, $2, $3)', [row?.id, name, email]);
  return { id: Number(row?.id), name, email };
}

// The codes made here carry the same seal as the ones of the app.
process.env.SEAL_SECRET = environment.SEAL_SECRET;

// Opens a session without the sign-in page, which has its own tests.
export async function signIn(context: BrowserContext, person: Person): Promise<Person> {
  const code = await newCode();
  await query('INSERT INTO sessions (code_hash, account_id) VALUES ($1, $2)', [hashOf(code), person.id]);
  await context.clearCookies();
  await context.addCookies([{ name: 'islaya', value: code, url: site, httpOnly: true, sameSite: 'Lax' }]);
  return person;
}

export const signInAs = async (context: BrowserContext, role: Role, name?: string) => signIn(context, await addPerson(role, name));

export async function mailTo(email: string): Promise<{ subject: string; text: string }> {
  const folder = environment.MAIL_FOLDER;
  let found: { to: string; subject: string; text: string } | undefined;
  await expect(async () => {
    for (const name of (await readdir(folder)).sort()) {
      const mail = JSON.parse(await readFile(join(folder, name), 'utf8')) as { to: string; subject: string; text: string };
      if (mail.to === email) found = mail;
    }
    expect(found).toBeDefined();
  }).toPass({ timeout: 5000 });
  if (!found) throw new Error('No email arrived.');
  return found;
}

export const linkIn = (text: string) => text.match(/https?:\/\/\S+/)?.[0] ?? '';

// Presses a button and returns the form request it sent, without letting it reach the server.
export async function hold(page: Page, press: () => Promise<void>): Promise<Request> {
  const caught = page.waitForRequest((request) => request.method() === 'POST');
  await page.route('**/*', (route) => (route.request().method() === 'POST' ? undefined : route.continue()));
  await press();
  const request = await caught;
  // Leaving the page drops the request that is still waiting.
  await page.goto('about:blank');
  await page.unroute('**/*');
  return request;
}

// Sends the same request again with the session that the browser has now.
export async function replay(page: Page, request: Request) {
  const headers = await request.allHeaders();
  const wanted = Object.fromEntries(Object.entries(headers).filter(([name]) => !name.startsWith(':') && !['content-length', 'cookie'].includes(name)));
  return page.request.post(request.url(), { headers: wanted, data: request.postDataBuffer() ?? undefined, maxRedirects: 0 });
}

// Every page is also watched for errors of the browser, such as a script that the policy of the page refuses.
export const test = base.extend<{ quietPage: void }>({
  quietPage: [
    async ({ page }: { page: Page }, use: () => Promise<void>) => {
      const problems: string[] = [];
      page.on('pageerror', (error) => problems.push(error.message));
      page.on('console', (message) => {
        // The waiting page answers with 503 on purpose, and only on the sites whose database falls asleep.
        const expected = [sleepySite, packedSite].some((address) => message.location().url.startsWith(address)) ? /status of (404|503)/ : /status of 404/;
        if (message.type() === 'error' && !expected.test(message.text())) problems.push(message.text());
      });
      await use();
      expect(problems).toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };
