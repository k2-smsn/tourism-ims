import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { findActor, findLink, requestSignUp, signIn, signOut } from '@/modules/identity';
import { forgetOldVisits } from '@/modules/identity/system';
import { networkOf } from '@/modules/identity/attempts';
import { database } from '@/platform/database';
import { WRONG_VALUES } from '../support/attacks';
import { addPerson, clearMails, linkIn, mails, outcomeOf, PASSWORD, refusalOf, rows, whileChanging } from '../support/world';

let number = 0;
const freshVisitor = () => ({ address: `192.0.2.${(number += 1)}` });
const AUDIT = ['audit_entries', 'audit_tip'];

describe('signing in', () => {
  it('opens a session and changes nothing else', async () => {
    const person = await addPerson('customer');
    const { changed, result } = await outcomeOf(() => signIn(freshVisitor(), { email: ` ${person.email.toUpperCase()} `, password: PASSWORD }));
    expect(changed).toEqual(['accounts', ...AUDIT, 'sessions']);
    expect((await findActor(result ?? '', 'x'))?.accountId).toBe(person.accountId);
  });

  it('gives one answer for a wrong password and an unknown email', async () => {
    const person = await addPerson('customer');
    const wrong = await refusalOf(() => signIn(freshVisitor(), { email: person.email, password: 'Wrong2026' }));
    const unknown = await refusalOf(() => signIn(freshVisitor(), { email: 'nobody@islaya.example', password: PASSWORD }));
    const invited = await addPerson('manager', 'invited');
    const early = await refusalOf(() => signIn(freshVisitor(), { email: invited.email, password: PASSWORD }));
    expect(new Set([wrong, unknown, early]).size).toBe(1);
  });

  it('tells that an account is closed only to somebody with the password', async () => {
    const { email } = await addPerson('manager', 'inactive');
    expect(await refusalOf(() => signIn(freshVisitor(), { email, password: PASSWORD }))).toMatch(/closed/);
    expect(await refusalOf(() => signIn(freshVisitor(), { email, password: 'Wrong2026' }))).toMatch(/incorrect/);
  });

  it('stops after five wrong passwords, also at the same moment, known or not', async () => {
    const person = await addPerson('customer');
    for (const email of [person.email, 'stranger@islaya.example']) {
      const answers = await Promise.all(
        Array.from({ length: 9 }, () => refusalOf(() => signIn(freshVisitor(), { email, password: 'Wrong2026' }))),
      );
      expect(answers.filter((answer) => /incorrect/.test(answer))).toHaveLength(5);
      expect(answers.filter((answer) => /too many/i.test(answer))).toHaveLength(4);
    }
    expect(await refusalOf(() => signIn(freshVisitor(), { email: person.email, password: PASSWORD }))).toMatch(/too many/i);
    await database().execute(sql`UPDATE attempts SET created_at = created_at - interval '16 minutes'`);
    await signIn(freshVisitor(), { email: person.email, password: PASSWORD });
  });

  it('checks the account again when it changes during the sign-in', async () => {
    const other = await addPerson('customer');
    for (const { change, message } of [
      { change: sql`status = 'inactive'`, message: /closed/ },
      { change: sql`password_hash = (SELECT password_hash || 'x' FROM accounts WHERE id = ${other.accountId})`, message: /incorrect/ },
    ]) {
      const person = await addPerson('customer');
      const statement = sql`UPDATE accounts SET ${change} WHERE id = ${person.accountId}`;
      const refusal = await whileChanging(statement, () => signIn(freshVisitor(), { email: person.email, password: PASSWORD }));
      expect(refusal).toMatch(message);
    }
  });

  it('starts counting again after a right password', async () => {
    const { email } = await addPerson('customer');
    for (let round = 0; round < 3; round += 1) {
      for (let turn = 0; turn < 4; turn += 1) await refusalOf(() => signIn(freshVisitor(), { email, password: 'Wrong2026' }));
      await signIn(freshVisitor(), { email, password: PASSWORD });
    }
  });

  it('stops one internet address after thirty', async () => {
    const visitor = freshVisitor();
    const answers = await Promise.all(
      Array.from({ length: 34 }, (_, index) => refusalOf(() => signIn(visitor, { email: `guess.${index}@islaya.example`, password: 'Wrong2026' }))),
    );
    expect(answers.filter((answer) => /too many/i.test(answer))).toHaveLength(4);
  });

  it('counts a whole network of the newer addresses as one', async () => {
    const guess = (address: string, index: number) => refusalOf(() => signIn({ address }, { email: `net.${index}@islaya.example`, password: 'Wrong2026' }));
    const answers = await Promise.all(Array.from({ length: 34 }, (_, index) => guess(`2001:db8:1:2:${(index * 1000).toString(16)}::${index + 1}`, index)));
    expect(answers.filter((answer) => /too many/i.test(answer))).toHaveLength(4);
    expect(await guess('2001:db8:1:3::1', 100)).toMatch(/incorrect/);
  });

  it('knows the network of an address however it is written', () => {
    for (const address of ['2001:db8::1', '2001:0DB8:0:0:1:2:3:4', '2001:db8:0:0:ffff::', '2001:db8::192.0.2.1', '2001:db8::1%eth0']) {
      expect(networkOf(address), address).toBe('2001:db8:0:0::/64');
    }
    expect(networkOf('::1')).toBe('0:0:0:0::/64');
    for (const address of ['192.0.2.7', '::ffff:192.0.2.7', '::FFFF:192.0.2.7']) expect(networkOf(address)).toBe('192.0.2.7');
    for (const address of ['unknown', '', '2001:db8', 'x'.repeat(60)]) expect(networkOf(address)).toBe(address);
  });

  it('refuses wrong values without an error', async () => {
    const { email } = await addPerson('customer');
    for (const value of WRONG_VALUES) {
      await refusalOf(() => signIn(freshVisitor(), { email: value, password: PASSWORD }));
      await refusalOf(() => signIn(freshVisitor(), { email, password: value }));
    }
  });

  it('never stores a password or a session code', async () => {
    const { email } = await addPerson('customer');
    const code = await signIn(freshVisitor(), { email, password: PASSWORD });
    await refusalOf(() => signIn(freshVisitor(), { email: 'secret.word@islaya.example', password: 'Secret-word-1' }));
    for (const table of ['accounts', 'sessions', 'attempts', 'audit_entries', 'account_links']) {
      const text = JSON.stringify(await rows(sql`SELECT * FROM ${sql.identifier(table)}`));
      for (const secret of [PASSWORD, code, 'Secret-word-1', 'secret.word']) expect(text).not.toContain(secret);
    }
  });
});

describe('an open session', () => {
  it('ends after an hour without use, and use keeps it open', async () => {
    const { email } = await addPerson('customer');
    const code = await signIn(freshVisitor(), { email, password: PASSWORD });
    const wait = (minutes: number) =>
      database().execute(sql`UPDATE sessions SET last_seen_at = last_seen_at - make_interval(mins => ${minutes})`);
    await wait(50);
    expect(await findActor(code, 'x')).not.toBeNull();
    await wait(50);
    expect(await findActor(code, 'x')).not.toBeNull();
    await wait(61);
    expect(await findActor(code, 'x')).toBeNull();
  });

  it('ends after twelve hours, however busy it is', async () => {
    const { email, accountId } = await addPerson('customer');
    const code = await signIn(freshVisitor(), { email, password: PASSWORD });
    const started = (age: string) => database().execute(sql`UPDATE sessions SET created_at = now() - ${age}::interval, last_seen_at = now() WHERE account_id = ${accountId}`);
    await started('11 hours 59 minutes');
    expect(await findActor(code, 'x')).not.toBeNull();
    await started('12 hours');
    expect(await findActor(code, 'x')).toBeNull();
    await forgetOldVisits();
    expect(await rows(sql`SELECT 1 FROM sessions WHERE account_id = ${accountId}`)).toEqual([]);
  });

  it('is not opened by a code that does not exist, or by the stored hash', async () => {
    const { email } = await addPerson('customer');
    await signIn(freshVisitor(), { email, password: PASSWORD });
    const [stored] = await rows<{ code_hash: string }>(sql`SELECT code_hash FROM sessions LIMIT 1`);
    for (const code of ['', 'x', stored?.code_hash ?? '', 'a\u0000b', 'x'.repeat(10_000)]) expect(await findActor(code, 'x')).toBeNull();
  });

  it('is closed by its owner only', async () => {
    const [person, stranger] = [await addPerson('customer'), await addPerson('customer')];
    const code = await signIn(freshVisitor(), { email: person.email, password: PASSWORD });
    expect((await outcomeOf(() => signOut(stranger, code))).changed).toEqual([]);
    expect((await outcomeOf(() => signOut(person, code))).changed).toEqual([...AUDIT, 'sessions']);
    expect(await findActor(code, 'x')).toBeNull();
    expect((await outcomeOf(() => signOut(person, code))).changed).toEqual([]);
  });
});

describe('cleaning up', () => {
  it('forgets old sessions, links and attempts, and keeps what still works', async () => {
    const person = await addPerson('customer');
    const enter = () => signIn(freshVisitor(), { email: person.email, password: PASSWORD });
    const ask = async (email: string) => {
      await clearMails();
      await requestSignUp(freshVisitor(), { email });
      return linkIn((await mails())[0]);
    };
    const [old, open] = [await enter(), await enter()];
    const [stale, fresh] = [await ask('gone@islaya.example'), await ask('new@islaya.example')];
    await forgetOldVisits();
    await database().execute(sql`UPDATE sessions SET last_seen_at = now() - interval '61 minutes' WHERE created_at = (SELECT min(created_at) FROM sessions WHERE account_id = ${person.accountId})`);
    await database().execute(sql`UPDATE account_links SET expires_at = now() - interval '25 hours' WHERE email = 'gone@islaya.example'`);
    await database().execute(sql`UPDATE attempts SET created_at = now() - interval '25 hours' WHERE id = (SELECT min(id) FROM attempts)`);
    const { changed, result } = await outcomeOf(forgetOldVisits);
    expect(changed).toEqual(['account_links', 'attempts', 'sessions']);
    expect(result).toBe(3);
    expect(await findActor(old, 'x')).toBeNull();
    expect((await findActor(open, 'x'))?.accountId).toBe(person.accountId);
    expect(await findLink('sign_up', stale)).toBeNull();
    expect(await findLink('sign_up', fresh)).toBe('new@islaya.example');
    expect(await rows(sql`SELECT 1 FROM account_links WHERE email = 'gone@islaya.example'`)).toEqual([]);
    expect(await forgetOldVisits()).toBe(0);
  });
});
