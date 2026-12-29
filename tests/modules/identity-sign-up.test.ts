import { sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { findTampering } from '@/modules/audit';
import { permissionsOf } from '@/modules/access';
import { findActor, findLink, finishSignUp, inviteStaff, requestSignUp } from '@/modules/identity';
import { database } from '@/platform/database';
import { fitsName, fitsPassword, WRONG_VALUES } from '../support/attacks';
import { addPerson, clearMails, linkIn, mails, outcomeOf, PASSWORD, refusalOf, rows } from '../support/world';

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

describe('making an account', () => {
  it('starts with an email and makes no account yet', async () => {
    const { changed } = await outcomeOf(() => requestSignUp(freshVisitor(), { email: freshEmail() }));
    expect(changed).toEqual(['account_links', 'attempts']);
  });

  it('makes one customer account from the link and signs in', async () => {
    const email = freshEmail();
    const link = await signUpLink(email);
    expect(await findLink('sign_up', link)).toBe(email);
    const visitor = freshVisitor();
    const input = { link, name: 'Lia Navarro', password: PASSWORD, agreed: 'yes' };
    const { changed, result } = await outcomeOf(() => finishSignUp(visitor, input));
    expect(changed).toEqual(['account_links', 'accounts', ...AUDIT, 'customers', 'sessions']);
    const actor = await findActor(result ?? '', visitor.address);
    expect(actor).toMatchObject({ role: 'customer', name: 'Lia Navarro' });
    expect(actor?.permissions).toEqual(await permissionsOf('customer'));
    expect(await refusalOf(() => finishSignUp(visitor, input))).toMatch(/already used/);
  });

  it('ignores a role or status sent along', async () => {
    const link = await signUpLink(freshEmail());
    const extra = { link, name: 'Lia', password: PASSWORD, agreed: 'yes', role: 'administrator', status: 'inactive', id: 1 };
    const code = await finishSignUp(freshVisitor(), extra);
    expect((await findActor(code, 'x'))?.role).toBe('customer');
  });

  it('makes one account when the link is used twice at the same moment', async () => {
    const email = freshEmail();
    const link = await signUpLink(email);
    const both = await Promise.allSettled(
      [1, 2].map(() => finishSignUp(freshVisitor(), { link, name: 'Lia', password: PASSWORD, agreed: 'yes' })),
    );
    expect(both.filter((one) => one.status === 'fulfilled')).toHaveLength(1);
    expect(await rows(sql`SELECT 1 FROM accounts WHERE email = ${email}`)).toHaveLength(1);
  });

  it('refuses to finish when the email got an account in the meantime', async () => {
    const administrator = await addPerson('administrator');
    const email = freshEmail();
    const link = await signUpLink(email);
    await inviteStaff(administrator, { name: 'Mika', email, role: 'manager' });
    await database().execute(sql`UPDATE account_links SET used_at = NULL WHERE purpose = 'sign_up' AND email = ${email}`);
    const { refusal, changed } = await outcomeOf(() => finishSignUp(freshVisitor(), { link, name: 'Lia', password: PASSWORD, agreed: 'yes' }));
    expect(refusal).toMatch(/already has an account/);
    expect(changed).toEqual([]);
  });

  it('answers the same for a known email, and tells only its owner', async () => {
    const known = await addPerson('customer');
    const { refusal, changed } = await outcomeOf(() => requestSignUp(freshVisitor(), { email: known.email }));
    expect(refusal).toBeNull();
    expect(changed).toEqual(['attempts']);
    expect((await mails())[0]?.text).toMatch(/already have one/);
  });

  it('refuses wrong values and changes nothing', async () => {
    const link = await signUpLink(freshEmail());
    const good = { link, name: 'Lia', password: PASSWORD, agreed: 'yes' };
    for (const field of Object.keys(good)) {
      for (const value of [...WRONG_VALUES, 'short1', 'onlyletters', '1234567890']) {
        if (field === 'name' && (fitsName(value) || value === 'onlyletters')) continue;
        if (field === 'password' && fitsPassword(value)) continue;
        const { refusal, changed } = await outcomeOf(() => finishSignUp(freshVisitor(), { ...good, [field]: value }));
        expect(refusal, `${field} ${String(JSON.stringify(value)).slice(0, 40)}`).not.toBeNull();
        expect(changed).toEqual([]);
      }
    }
    expect((await outcomeOf(() => finishSignUp(freshVisitor(), good))).refusal).toBeNull();
    for (const email of [...WRONG_VALUES, 'a@b', 'a b@islaya.example', '@islaya.example', 'a@islaya.example\nBcc: x@y.example']) {
      expect((await outcomeOf(() => requestSignUp(freshVisitor(), { email }))).changed).toEqual([]);
    }
  });
});

describe('limits on emails', () => {
  it('sends five emails to one person in a day, known or not', async () => {
    for (const email of [freshEmail(), (await addPerson('customer')).email]) {
      const answers = await Promise.allSettled(Array.from({ length: 8 }, () => requestSignUp(freshVisitor(), { email })));
      expect(answers.filter((one) => one.status === 'fulfilled')).toHaveLength(5);
    }
  });

  it('allows twenty from one internet address', async () => {
    const visitor = freshVisitor();
    const answers = await Promise.allSettled(Array.from({ length: 25 }, () => requestSignUp(visitor, { email: freshEmail() })));
    expect(answers.filter((one) => one.status === 'fulfilled')).toHaveLength(20);
  });

  it('allows twenty from one network of the newer addresses', async () => {
    const answers = await Promise.allSettled(
      Array.from({ length: 25 }, (_, index) => requestSignUp({ address: `2001:db8:9:9::${index + 1}` }, { email: freshEmail() })),
    );
    expect(answers.filter((one) => one.status === 'fulfilled')).toHaveLength(20);
  });

  it('leaves an audit trail that is whole', async () => {
    expect(await findTampering()).toBeNull();
  });
});
