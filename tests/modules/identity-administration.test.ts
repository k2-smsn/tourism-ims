import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { STAFF_ROLES } from '@/modules/access';
import * as identity from '@/modules/identity';
import {
  changeRole, choosePassword, closeAccount, findActor, findLink, inviteFirstAdministrator, inviteStaff, listAccounts,
  reopenAccount, sendPasswordLink, signIn,
} from '@/modules/identity';
import { attackActions, fitsName, madeUpId } from '../support/attacks';
import { addPerson, clearMails, linkIn, mails, one, outcomeOf, PASSWORD, refusalOf } from '../support/world';

let number = 0;
const freshEmail = () => `new.${(number += 1)}@islaya.example`;
const visitor = { address: '203.0.113.50' };

attackActions(
  'identity',
  identity,
  {
    listAccounts: { run: listAccounts, who: ['administrator'], good: () => ({}), changes: [] },
    findAccount: {
      run: (actor, input: { accountId: unknown }) => identity.findAccount(actor, input.accountId),
      who: ['administrator'],
      good: (actor) => ({ accountId: actor.accountId }),
      changes: [],
      accepts: { accountId: madeUpId },
    },
    inviteStaff: {
      run: inviteStaff,
      who: ['administrator'],
      good: () => ({ name: 'Mika Santos', email: freshEmail(), role: 'manager' }),
      changes: ['account_links', 'accounts'],
      accepts: { name: fitsName },
    },
    sendPasswordLink: {
      run: sendPasswordLink,
      who: ['administrator'],
      good: async () => ({ accountId: (await addPerson('manager')).accountId }),
      changes: ['account_links'],
    },
    changeRole: {
      run: changeRole,
      who: ['administrator'],
      good: async () => ({ accountId: (await addPerson('manager')).accountId, role: 'accounting' }),
      changes: ['accounts'],
    },
    closeAccount: {
      run: closeAccount,
      who: ['administrator'],
      good: async () => ({ accountId: (await addPerson('customer')).accountId }),
      changes: ['accounts'],
    },
    reopenAccount: {
      run: reopenAccount,
      who: ['administrator'],
      good: async () => ({ accountId: (await addPerson('manager', 'inactive')).accountId }),
      changes: ['accounts'],
    },
  },
  // These belong to visitors or to everybody, and have their own tests.
  [
    'accountNames', 'closedAccounts', 'lockStaffMember', 'staffMembers',
    'changePassword', 'choosePassword', 'findActor', 'findLink', 'finishSignUp', 'forgetOldVisits', 'inviteFirstAdministrator',
    'readOwnAccount', 'rememberBrowser', 'renameAccount', 'requestPasswordLink', 'requestSignUp', 'signIn', 'signOut',
  ],
);

describe('managing accounts', () => {
  it('never shows a link or a password to the administrator', async () => {
    const administrator = await addPerson('administrator');
    await clearMails();
    const accountId = await inviteStaff(administrator, { name: 'Mika Santos', email: freshEmail(), role: 'tour_guide' });
    const code = linkIn((await mails())[0]);
    const views = JSON.stringify([await identity.findAccount(administrator, accountId), await listAccounts(administrator, {})]);
    expect(views).not.toContain(code);
    expect(views).not.toMatch(/hash|password/i);
  });

  it('opens an invited account only after its owner chose a password', async () => {
    const administrator = await addPerson('administrator');
    const email = freshEmail();
    await clearMails();
    await inviteStaff(administrator, { name: 'Mika Santos', email, role: 'travel_staff' });
    await refusalOf(() => signIn(visitor, { email, password: PASSWORD }));
    await choosePassword(visitor, { link: linkIn((await mails())[0]), password: PASSWORD });
    const actor = await findActor(await signIn(visitor, { email, password: PASSWORD }), visitor.address);
    expect(actor?.role).toBe('travel_staff');
  });

  it('refuses an email that is taken, also in capitals and at the same moment', async () => {
    const administrator = await addPerson('administrator');
    const taken = await addPerson('customer');
    expect(await refusalOf(() => inviteStaff(administrator, { name: 'Mika', email: taken.email.toUpperCase(), role: 'manager' }))).toMatch(/already uses/);
    const email = freshEmail();
    const both = await Promise.allSettled([1, 2].map(() => inviteStaff(administrator, { name: 'Mika', email, role: 'manager' })));
    expect(both.filter((one) => one.status === 'fulfilled')).toHaveLength(1);
  });

  it('keeps nobody from being closed or changed by themselves', async () => {
    const administrator = await addPerson('administrator');
    const { accountId } = administrator;
    for (const work of [
      () => closeAccount(administrator, { accountId }),
      () => changeRole(administrator, { accountId, role: 'manager' }),
      () => sendPasswordLink(administrator, { accountId }),
      () => reopenAccount(administrator, { accountId }),
    ]) {
      expect(await refusalOf(work)).toMatch(/another administrator/i);
    }
  });

  it('never leaves the system without an administrator when two close each other', async () => {
    for (let round = 0; round < 5; round += 1) {
      const [first, second] = [await addPerson('administrator'), await addPerson('administrator')];
      const both = await Promise.allSettled([
        closeAccount(first, { accountId: second.accountId }),
        closeAccount(second, { accountId: first.accountId }),
      ]);
      expect(both.filter((one) => one.status === 'fulfilled')).toHaveLength(1);
    }
  });

  it('checks the administrator again at the time of the change', async () => {
    const [closed, demoted] = [await addPerson('administrator'), await addPerson('administrator')];
    const other = await addPerson('administrator');
    const { accountId } = await addPerson('manager');
    await closeAccount(other, { accountId: closed.accountId });
    await changeRole(other, { accountId: demoted.accountId, role: 'manager' });
    for (const actor of [closed, demoted]) {
      expect(await refusalOf(() => closeAccount(actor, { accountId }))).toMatch(/just changed/);
    }
  });

  it('allows each step only in its own state', async () => {
    const administrator = await addPerson('administrator');
    const target = async (status: 'active' | 'invited' | 'inactive') => ({ accountId: (await addPerson('manager', status)).accountId });
    const allowed = async (work: (actor: typeof administrator, input: { accountId: number }) => Promise<void>) => {
      const states = [];
      for (const status of ['invited', 'active', 'inactive'] as const) {
        const input = await target(status);
        if ((await outcomeOf(() => work(administrator, input))).refusal === null) states.push(status);
      }
      return states;
    };
    expect(await allowed(closeAccount)).toEqual(['invited', 'active']);
    expect(await allowed(reopenAccount)).toEqual(['inactive']);
    expect(await allowed(sendPasswordLink)).toEqual(['invited', 'active']);
  });

  it('refuses the same step a second time', async () => {
    const administrator = await addPerson('administrator');
    const { accountId } = await addPerson('manager');
    await closeAccount(administrator, { accountId });
    expect(await refusalOf(() => closeAccount(administrator, { accountId }))).toMatch(/already closed/);
    await reopenAccount(administrator, { accountId });
    expect(await refusalOf(() => reopenAccount(administrator, { accountId }))).toMatch(/already open/);
    await changeRole(administrator, { accountId, role: 'accounting' });
    expect(await refusalOf(() => changeRole(administrator, { accountId, role: 'accounting' }))).toMatch(/already has/);
  });

  it('never turns a customer into staff, or staff into a customer', async () => {
    const administrator = await addPerson('administrator');
    const customer = await addPerson('customer');
    for (const role of STAFF_ROLES) {
      expect(await refusalOf(() => changeRole(administrator, { accountId: customer.accountId, role }))).toMatch(/customer/);
    }
    const { accountId } = await addPerson('manager');
    await refusalOf(() => changeRole(administrator, { accountId, role: 'customer' }));
    await refusalOf(() => inviteStaff(administrator, { name: 'Mika', email: freshEmail(), role: 'customer' }));
  });

  it('ends sessions and links when an account is closed', async () => {
    const administrator = await addPerson('administrator');
    const person = await addPerson('manager');
    const session = await signIn(visitor, { email: person.email, password: PASSWORD });
    await clearMails();
    await sendPasswordLink(administrator, { accountId: person.accountId });
    const link = linkIn((await mails())[0]);
    expect(await findLink('choose_password', link)).toBe(person.email);
    await closeAccount(administrator, { accountId: person.accountId });
    expect(await findActor(session, visitor.address)).toBeNull();
    expect(await findLink('choose_password', link)).toBeNull();
    await refusalOf(() => choosePassword(visitor, { link, password: PASSWORD }));
    await reopenAccount(administrator, { accountId: person.accountId });
    expect(await findActor(session, visitor.address)).toBeNull();
  });

  it('gives a person who never chose a password a new invitation after opening again', async () => {
    const administrator = await addPerson('administrator');
    const { accountId } = await addPerson('manager', 'invited');
    await closeAccount(administrator, { accountId });
    await reopenAccount(administrator, { accountId });
    expect((await identity.findAccount(administrator, accountId))?.status).toBe('invited');
    expect((await outcomeOf(() => sendPasswordLink(administrator, { accountId }))).refusal).toBeNull();
  });

  it('applies a new role to a session that is already open', async () => {
    const administrator = await addPerson('administrator');
    const person = await addPerson('manager');
    const session = await signIn(visitor, { email: person.email, password: PASSWORD });
    await changeRole(administrator, { accountId: person.accountId, role: 'tour_guide' });
    expect((await findActor(session, visitor.address))?.role).toBe('tour_guide');
  });

  it('finds accounts by text, and treats odd filters as text', async () => {
    const administrator = await addPerson('administrator');
    const email = 'needle_1%x@islaya.example';
    await inviteStaff(administrator, { name: 'Needle Reyes', email, role: 'manager' });
    const found = async (filter: Parameters<typeof listAccounts>[1]) => (await listAccounts(administrator, filter)).total;
    expect(await found({ search: 'NEEDLE' })).toBe(1);
    expect(await found({ search: 'needle_1%x' })).toBe(1);
    expect(await found({ search: "' OR 1=1 --" })).toBe(0);
    expect(await found({ search: '%' })).toBe(1);
    expect(await found({ search: 'a\u0000b\\' })).toBe(0);
    expect(await found({ role: 'manager' })).toBeGreaterThan(0);
    expect(await found({ role: 'king' })).toBe(0);
    expect(await found({ status: 'asleep' })).toBe(0);
    for (const page of [0, -5, 1.5, 1e9, Number.NaN]) await listAccounts(administrator, { page });
  });

  it('makes the first administrator once', async () => {
    expect(await refusalOf(() => inviteFirstAdministrator({ name: 'Ada', email: freshEmail() }))).toMatch(/already an administrator/);
    const { count } = await one<{ count: string }>(sql`SELECT count(*) FROM accounts WHERE name = 'Ada'`);
    expect(count).toBe('0');
  });
});
