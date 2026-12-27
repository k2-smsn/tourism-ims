import { readFile } from 'node:fs/promises';
import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { findTampering } from '@/modules/audit';
import { changePassword, findActor, readOwnAccount, signIn } from '@/modules/identity';
import { fitsPassword, WRONG_VALUES } from '../support/attacks';
import { addPerson, outcomeOf, PASSWORD, refusalOf, whileChanging } from '../support/world';

let number = 0;
const freshVisitor = () => ({ address: `192.0.2.${(number += 1)}` });
const AUDIT = ['audit_entries', 'audit_tip'];

describe('changing a password', () => {
  it('keeps this device and signs out the others', async () => {
    const person = await addPerson('accounting');
    const input = { email: person.email, password: PASSWORD };
    const [here, elsewhere] = [await signIn(freshVisitor(), input), await signIn(freshVisitor(), input)];
    const { changed } = await outcomeOf(() => changePassword(person, here, { current: PASSWORD, password: 'Lantern2027' }));
    expect(changed).toEqual(['accounts', ...AUDIT, 'sessions']);
    expect(await findActor(here, 'x')).not.toBeNull();
    expect(await findActor(elsewhere, 'x')).toBeNull();
  });

  it('needs the current password, and guessing it counts', async () => {
    const person = await addPerson('customer');
    const here = await signIn(freshVisitor(), { email: person.email, password: PASSWORD });
    const guess = () => refusalOf(() => changePassword(person, here, { current: 'Wrong2026', password: 'Lantern2027' }));
    for (let turn = 0; turn < 5; turn += 1) expect(await guess()).toMatch(/incorrect/);
    expect(await guess()).toMatch(/too many/i);
    expect(await refusalOf(() => changePassword(person, here, { current: PASSWORD, password: 'Lantern2027' }))).toMatch(/too many/i);
  });

  it('refuses the same password again and wrong values', async () => {
    const person = await addPerson('customer');
    const here = await signIn(freshVisitor(), { email: person.email, password: PASSWORD });
    await refusalOf(() => changePassword(person, here, { current: PASSWORD, password: PASSWORD }));
    for (const value of WRONG_VALUES.filter((one) => !fitsPassword(one))) {
      expect((await outcomeOf(() => changePassword(person, here, { current: PASSWORD, password: value }))).changed).toEqual([]);
    }
  });

  it('is saved once when two devices change it at the same moment', async () => {
    const person = await addPerson('customer');
    const here = await signIn(freshVisitor(), { email: person.email, password: PASSWORD });
    const both = await Promise.allSettled(
      ['Lantern2027', 'Harvest2028'].map((password) => changePassword(person, here, { current: PASSWORD, password })),
    );
    expect(both.filter((one) => one.status === 'fulfilled')).toHaveLength(1);
  });

  it('stops when the account is closed in the meantime', async () => {
    const person = await addPerson('manager');
    const here = await signIn(freshVisitor(), { email: person.email, password: PASSWORD });
    const refusal = await whileChanging(sql`UPDATE accounts SET status = 'inactive' WHERE id = ${person.accountId}`, () =>
      changePassword(person, here, { current: PASSWORD, password: 'Lantern2027' }),
    );
    expect(refusal).toMatch(/just changed/);
  });

  it('keeps the real cost of a guess high', async () => {
    const source = await readFile('src/modules/identity/passwords.ts', 'utf8');
    expect(source).toContain('{ N: 2 ** 15, r: 8, p: 3,');
  });

  it('shows only the own account', async () => {
    const person = await addPerson('customer');
    expect(await readOwnAccount(person)).toEqual({ email: person.email, name: person.name });
    expect(await findTampering()).toBeNull();
  });
});
