import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import {
  changePassword, choosePassword, findActor, findLink, finishSignUp, rememberBrowser, requestPasswordLink, signIn,
} from '@/modules/identity';
import { newCode } from '@/modules/identity/codes';
import { closeDatabase } from '@/platform/database';
import { hasSeal } from '@/platform/seal';
import { WRONG_VALUES } from '../support/attacks';
import { addPerson, clearMails, linkIn, mails, outcomeOf, PASSWORD, refusalOf, rows, type TestPerson } from '../support/world';

let number = 0;
const freshAddress = () => `198.51.100.${(number += 1)}`;
const NEW = 'Lantern2027';

const enter = (email: string, browser?: string, password = PASSWORD, address = freshAddress()) => signIn({ address, browser }, { email, password });
const guess = (email: string, browser?: string, address?: string) => refusalOf(() => enter(email, browser, 'Wrong2026', address));
// A stranger sends wrong passwords until nobody gets in any more.
async function lockOut({ email }: TestPerson): Promise<void> {
  for (let turn = 0; turn < 5; turn += 1) await guess(email);
  expect(await refusalOf(() => enter(email))).toMatch(/too many/i);
}

describe('a browser that is known', () => {
  it('lets its person in while a stranger uses up the attempts', async () => {
    const person = await addPerson('customer');
    const browser = await rememberBrowser(undefined, person.accountId);
    await lockOut(person);
    const code = await enter(person.email, browser);
    expect((await findActor(code, 'x'))?.accountId).toBe(person.accountId);
    // The stranger gains nothing from it.
    expect(await refusalOf(() => enter(person.email))).toMatch(/too many/i);
  });

  it('does not depend on what others do from the same address', async () => {
    const person = await addPerson('customer');
    const browser = await rememberBrowser(undefined, person.accountId);
    const address = freshAddress();
    for (let turn = 0; turn < 30; turn += 1) await guess(`other.${turn}@islaya.example`, undefined, address);
    expect(await refusalOf(() => enter(person.email, undefined, PASSWORD, address))).toMatch(/too many/i);
    await enter(person.email, browser, PASSWORD, address);
  });

  it('has five attempts itself, also at the same moment, and they are its own', async () => {
    const person = await addPerson('customer');
    const [browser, second] = [await rememberBrowser(undefined, person.accountId), await rememberBrowser(undefined, person.accountId)];
    const answers = await Promise.all(Array.from({ length: 9 }, () => guess(person.email, browser)));
    expect(answers.filter((answer) => /incorrect/.test(answer))).toHaveLength(5);
    expect(answers.filter((answer) => /too many/i.test(answer))).toHaveLength(4);
    expect(await refusalOf(() => enter(person.email, browser))).toMatch(/too many/i);
    await enter(person.email, second);
    await enter(person.email);
  });

  it('is known for its own accounts only, and cannot be made up', async () => {
    const [person, stranger] = [await addPerson('customer'), await addPerson('customer')];
    const [own, other] = [await rememberBrowser(undefined, person.accountId), await rememberBrowser(undefined, stranger.accountId)];
    const [code = '', seal = ''] = own.split('.');
    const [otherCode = ''] = other.split('.');
    await lockOut(person);
    const wrong = [other, `${otherCode}.${seal}`, code, `${code}.`, `.${seal}`, seal, `${code}.${seal.slice(0, -2)}`, `${code}.${seal.toUpperCase()}`, await newCode(), 'x'.repeat(10_000), '.'.repeat(10_000), ''];
    for (const browser of wrong) expect(await refusalOf(() => enter(person.email, browser)), browser.slice(0, 60)).toMatch(/too many/i);
    await enter(person.email, own);
  });

  it('opens nothing by itself', async () => {
    const person = await addPerson('customer');
    const browser = await rememberBrowser(undefined, person.accountId);
    expect([await findActor(browser, 'x'), await findLink('choose_password', browser)]).toEqual([null, null]);
    expect(await guess(person.email, browser)).toMatch(/incorrect/);
    await rows(sql`UPDATE accounts SET status = 'inactive' WHERE id = ${person.accountId}`);
    expect(await refusalOf(() => enter(person.email, browser))).toMatch(/closed/);
  });

  it('keeps several accounts, the newest first, and never more than eight', async () => {
    const people: TestPerson[] = [];
    for (let turn = 0; turn < 9; turn += 1) people.push(await addPerson('customer'));
    let browser: string | undefined;
    for (const { accountId } of people) browser = await rememberBrowser(browser, accountId);
    expect(browser?.split('.')).toHaveLength(9);
    expect(await rememberBrowser(browser, people[8]?.accountId ?? 0)).toBe(browser);
    for (const person of people.slice(0, 2)) await lockOut(person);
    expect(await refusalOf(() => enter(people[0]?.email ?? '', browser))).toMatch(/too many/i);
    await enter(people[1]?.email ?? '', browser);
  });

  it('gets a code of its own in place of one that does not look like it', async () => {
    const person = await addPerson('customer');
    for (const value of WRONG_VALUES.filter((one) => typeof one === 'string')) {
      expect((await rememberBrowser(value, person.accountId)).split('.')[0]).toMatch(/^[\w-]{43}$/);
    }
    await expect(rememberBrowser(undefined, (await addPerson('manager', 'invited')).accountId)).rejects.toThrow(/with a password/);
  });

  it('is written down nowhere', async () => {
    const person = await addPerson('customer');
    const browser = await rememberBrowser(undefined, person.accountId);
    await guess(person.email, browser);
    const text = JSON.stringify([await rows(sql`SELECT * FROM attempts`), await rows(sql`SELECT * FROM audit_entries`)]);
    for (const part of browser.split('.')) expect(text).not.toContain(part);
  });
});

describe('a new password', () => {
  it('makes every other browser unknown, and the one that chose it known', async () => {
    const person = await addPerson('customer');
    const old = await rememberBrowser(undefined, person.accountId);
    await lockOut(person);
    await clearMails();
    await requestPasswordLink({ address: freshAddress() }, { email: person.email });
    const accountId = await choosePassword({ address: freshAddress() }, { link: linkIn((await mails())[0]), password: NEW });
    expect(accountId).toBe(person.accountId);
    const browser = await rememberBrowser(undefined, accountId);
    await lockOut(person);
    expect(await refusalOf(() => enter(person.email, old, NEW))).toMatch(/too many/i);
    await enter(person.email, browser, NEW);
  });

  it('can be chosen in an open session while a stranger uses up the attempts', async () => {
    const person = await addPerson('customer');
    const browser = await rememberBrowser(undefined, person.accountId);
    const code = await enter(person.email, browser);
    await lockOut(person);
    const change = (current: string, known?: string) => changePassword(person, code, { current, password: NEW }, known);
    expect(await refusalOf(() => change(PASSWORD))).toMatch(/too many/i);
    // Guessing in the session of somebody else counts there as well.
    for (let turn = 0; turn < 4; turn += 1) expect(await refusalOf(() => change('Wrong2026', browser))).toMatch(/incorrect/);
    await change(PASSWORD, browser);
  });
});

describe('a code that somebody made up', () => {
  it('has no seal, whatever it is', async () => {
    const code = await newCode();
    expect(code).toMatch(/^[\w-]{43}\.[\w-]{43}$/);
    expect(await hasSeal(code)).toBe(true);
    const [text = '', seal = ''] = code.split('.');
    const changed = `${text.startsWith('a') ? 'b' : 'a'}${text.slice(1)}`;
    const wrong = [...WRONG_VALUES, text, seal, `${changed}.${seal}`, `${text}.${seal}=`, `${text}..${seal}`, `${code}.${seal}`, ` ${code}`, `${text}.${text}`];
    for (const value of wrong) expect(await hasSeal(value), String(value).slice(0, 60)).toBe(false);
  });

  it('is refused without a question to the database', async () => {
    const [made, real] = [`${'a'.repeat(43)}.${'b'.repeat(43)}`, await newCode()];
    const address = process.env.DATABASE_URL;
    await closeDatabase();
    process.env.DATABASE_URL = 'postgres://nobody@127.0.0.1:1/nothing';
    try {
      const visitor = { address: freshAddress() };
      const finish = (link: string) => finishSignUp(visitor, { link, name: 'Lia Santos', password: NEW, agreed: 'yes' });
      const choose = (link: string) => choosePassword(visitor, { link, password: NEW });
      expect([await findActor(made, 'x'), await findLink('sign_up', made)]).toEqual([null, null]);
      for (const send of [finish, choose]) expect(await refusalOf(() => send(made))).toMatch(/expired or was already used/);
      // The same with a seal does ask, and there is no database here.
      for (const ask of [() => findActor(real, 'x'), () => findLink('sign_up', real), () => finish(real), () => choose(real)]) await expect(ask()).rejects.toThrow(/ECONNREFUSED/);
    } finally {
      await closeDatabase();
      process.env.DATABASE_URL = address;
    }
  });
});

it('remembering a browser changes nothing in the database', async () => {
  const person = await addPerson('customer');
  expect((await outcomeOf(() => rememberBrowser(undefined, person.accountId))).changed).toEqual([]);
});
