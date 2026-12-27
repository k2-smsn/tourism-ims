import { sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { choosePassword, findActor, findLink, finishSignUp, requestPasswordLink, requestSignUp, signIn } from '@/modules/identity';
import { answer } from '@/modules/identity/links';
import { database } from '@/platform/database';
import { fitsPassword, WRONG_VALUES } from '../support/attacks';
import { addPerson, clearMails, linkIn, mails, outcomeOf, PASSWORD, refusalOf, rows, whileChanging } from '../support/world';

let number = 0;
const freshEmail = () => `person.${(number += 1)}@islaya.example`;
const freshVisitor = () => ({ address: `198.51.100.${(number += 1)}` });
const AUDIT = ['audit_entries', 'audit_tip'];

async function signUpLink(email: string) {
  await clearMails();
  await requestSignUp(freshVisitor(), { email });
  return linkIn((await mails()).at(-1));
}

beforeEach(clearMails);

describe('choosing a new password', () => {
  it('sends a link only to an open account, with the same answer for everybody', async () => {
    const [open, invited, closed] = [await addPerson('manager'), await addPerson('manager', 'invited'), await addPerson('manager', 'inactive')];
    for (const { email, expected } of [
      { email: open.email, expected: 1 },
      { email: invited.email, expected: 0 },
      { email: closed.email, expected: 0 },
      { email: freshEmail(), expected: 0 },
    ]) {
      await clearMails();
      answer.milliseconds = 250;
      const started = performance.now();
      expect((await outcomeOf(() => requestPasswordLink(freshVisitor(), { email }))).refusal).toBeNull();
      expect(performance.now() - started).toBeGreaterThan(240);
      answer.milliseconds = 20;
      expect(await mails()).toHaveLength(expected);
    }
  });

  it('changes the password once and signs out every device', async () => {
    const person = await addPerson('customer');
    const session = await signIn(freshVisitor(), { email: person.email, password: PASSWORD });
    await requestPasswordLink(freshVisitor(), { email: person.email });
    const link = linkIn((await mails())[0]);
    const { changed } = await outcomeOf(() => choosePassword(freshVisitor(), { link, password: 'Lantern2027' }));
    expect(changed).toEqual(['account_links', 'accounts', ...AUDIT, 'sessions']);
    expect(await findActor(session, 'x')).toBeNull();
    await refusalOf(() => signIn(freshVisitor(), { email: person.email, password: PASSWORD }));
    await signIn(freshVisitor(), { email: person.email, password: 'Lantern2027' });
    expect(await refusalOf(() => choosePassword(freshVisitor(), { link, password: 'Another2028' }))).toMatch(/already used/);
  });

  it('keeps only the newest link working', async () => {
    const person = await addPerson('customer');
    await requestPasswordLink(freshVisitor(), { email: person.email });
    await requestPasswordLink(freshVisitor(), { email: person.email });
    const [older, newer] = (await mails()).map(linkIn);
    expect(await findLink('choose_password', older)).toBeNull();
    expect(await findLink('choose_password', newer)).toBe(person.email);
  });

  it('leaves one working link when two are asked for at the same moment', async () => {
    const person = await addPerson('customer');
    await Promise.all([1, 2].map(() => requestPasswordLink(freshVisitor(), { email: person.email })));
    expect(await rows(sql`SELECT 1 FROM account_links WHERE email = ${person.email} AND used_at IS NULL`)).toHaveLength(1);
    const ask = () => requestPasswordLink(freshVisitor(), { email: person.email });
    await whileChanging(sql`UPDATE accounts SET status = 'inactive' WHERE id = ${person.accountId}`, ask);
    expect(await mails()).toHaveLength(2);
  });

  it('takes one password when a link is used twice at the same moment', async () => {
    const person = await addPerson('customer');
    await requestPasswordLink(freshVisitor(), { email: person.email });
    const link = linkIn((await mails())[0]);
    const both = await Promise.allSettled(['Lantern2027', 'Harvest2028'].map((password) => choosePassword(freshVisitor(), { link, password })));
    expect(both.filter((one) => one.status === 'fulfilled')).toHaveLength(1);
  });

  it('never opens an account that is closed, or that is being closed', async () => {
    for (const early of [true, false]) {
      const person = await addPerson('manager');
      await clearMails();
      await requestPasswordLink(freshVisitor(), { email: person.email });
      const link = linkIn((await mails())[0]);
      const close = sql`UPDATE accounts SET status = 'inactive' WHERE id = ${person.accountId}`;
      const choose = () => choosePassword(freshVisitor(), { link, password: 'Lantern2027' });
      if (early) await database().execute(close);
      expect(early ? await refusalOf(choose) : await whileChanging(close, choose)).toMatch(/closed/);
      expect(await rows(sql`SELECT 1 FROM accounts WHERE id = ${person.accountId} AND status = 'inactive'`)).toHaveLength(1);
    }
  });

  it('refuses a link after its time, and a link of the other kind', async () => {
    const person = await addPerson('customer');
    await requestPasswordLink(freshVisitor(), { email: person.email });
    const link = linkIn((await mails())[0]);
    const signUp = await signUpLink(freshEmail());
    await refusalOf(() => choosePassword(freshVisitor(), { link: signUp, password: PASSWORD }));
    await refusalOf(() => finishSignUp(freshVisitor(), { link, name: 'Lia', password: PASSWORD, agreed: 'yes' }));
    await database().execute(sql`UPDATE account_links SET expires_at = now() - interval '1 second' WHERE email = ${person.email}`);
    expect(await refusalOf(() => choosePassword(freshVisitor(), { link, password: PASSWORD }))).toMatch(/expired/);
  });

  it('refuses wrong values and keeps the link usable', async () => {
    const person = await addPerson('customer');
    await requestPasswordLink(freshVisitor(), { email: person.email });
    const good = { link: linkIn((await mails())[0]), password: 'Lantern2027' };
    for (const field of ['link', 'password']) {
      for (const value of WRONG_VALUES.filter((one) => field === 'link' || !fitsPassword(one))) {
        const { refusal, changed } = await outcomeOf(() => choosePassword(freshVisitor(), { ...good, [field]: value }));
        expect(refusal).not.toBeNull();
        expect(changed).toEqual([]);
      }
    }
    expect((await outcomeOf(() => choosePassword(freshVisitor(), good))).refusal).toBeNull();
  });
});
