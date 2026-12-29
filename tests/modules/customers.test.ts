import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import * as customers from '@/modules/customers';
import {
  addCustomer, customerIdsNamed, customerOf, customersByIds, editCustomer, editOwnProfile, findCustomer, listCustomers,
  lockCustomer, readOwnProfile,
} from '@/modules/customers';
import { finishSignUp, readOwnAccount, requestSignUp } from '@/modules/identity';
import { change, database } from '@/platform/database';
import { attackActions, fitsName, fitsText, madeUpId } from '../support/attacks';
import { addPerson, clearMails, linkIn, mails, outcomeOf, PASSWORD, refusalOf, whileChanging } from '../support/world';

let number = 0;
const details = () => ({ name: 'Lia Santos', email: `walk.in.${(number += 1)}@islaya.example`, phone: '0900 111 2222', address: '7 Palm Road', note: 'Likes mornings' });
const addOne = async () => addCustomer(await addPerson('travel_staff'), details());
const fits = { name: fitsName, phone: madeUpId, address: fitsText(200), note: fitsText(1000) };

attackActions(
  'customers',
  customers,
  {
    listCustomers: { run: listCustomers, who: ['manager', 'travel_staff', 'accounting'], good: () => ({}), changes: [] },
    findCustomer: {
      run: (actor, input: { customerId: unknown }) => findCustomer(actor, input.customerId),
      who: ['manager', 'travel_staff', 'accounting'],
      good: async () => ({ customerId: await addOne() }),
      changes: [],
      accepts: { customerId: madeUpId },
    },
    addCustomer: {
      run: addCustomer,
      who: ['travel_staff'],
      good: details,
      changes: ['customers'],
      optional: ['email', 'phone', 'address', 'note'],
      accepts: fits,
    },
    editCustomer: {
      run: editCustomer,
      who: ['travel_staff'],
      good: async () => ({ ...details(), customerId: await addOne() }),
      changes: ['customers'],
      optional: ['email', 'phone', 'address', 'note'],
      accepts: fits,
    },
    readOwnProfile: { run: readOwnProfile, who: ['customer'], good: () => ({}), changes: [] },
    editOwnProfile: {
      run: editOwnProfile,
      who: ['customer'],
      good: () => ({ phone: '0900 555 6666', address: '9 Palm Road' }),
      changes: ['customers'],
      optional: ['phone', 'address'],
      accepts: fits,
    },
  },
  ['customerIdsNamed', 'customerOf', 'customersByIds', 'lockCustomer', 'onCustomerSignedUp'],
);

async function signUp(email: string) {
  await clearMails();
  await requestSignUp({ address: '203.0.113.77' }, { email });
  return finishSignUp({ address: '203.0.113.77' }, { link: linkIn((await mails())[0]), name: 'Lia Reyes', password: PASSWORD, agreed: 'yes' });
}

describe('customers', () => {
  it('get their account when they sign up with an email that staff wrote down', async () => {
    const staff = await addPerson('travel_staff');
    const known = details();
    const customerId = await addCustomer(staff, known);
    await signUp(known.email);
    const customer = await findCustomer(staff, customerId);
    expect(customer?.accountId).not.toBeNull();
    expect(customer).toMatchObject({ name: 'Lia Reyes', phone: known.phone, note: known.note });
    await signUp('new.face@islaya.example');
    expect((await listCustomers(staff, { search: 'new.face' })).total).toBe(1);
  });

  it('never see the note that staff wrote', async () => {
    const customer = await addPerson('customer');
    const staff = await addPerson('travel_staff');
    await editCustomer(staff, { customerId: customer.customerId, name: 'Casey Cruz', email: customer.email, phone: '', address: '', note: 'Always late' });
    expect(JSON.stringify(await readOwnProfile(customer))).not.toContain('Always late');
    expect((await readOwnAccount(customer)).name).toBe('Casey Cruz');
  });

  it('change only their own details', async () => {
    const [first, second] = [await addPerson('customer'), await addPerson('customer')];
    const before = await readOwnProfile(second);
    await editOwnProfile(first, { phone: '0900 777 8888', address: '', customerId: second.customerId, name: 'Other' } as never);
    expect(await readOwnProfile(second)).toEqual(before);
    expect(await readOwnProfile(first)).toMatchObject({ phone: '0900 777 8888', address: null, name: first.name });
  });

  it('keep the email they sign in with', async () => {
    const staff = await addPerson('travel_staff');
    const customer = await addPerson('customer');
    const input = { ...details(), customerId: customer.customerId };
    expect(await refusalOf(() => editCustomer(staff, input))).toMatch(/stays as it is/);
    expect((await outcomeOf(() => editCustomer(staff, { ...input, email: customer.email }))).changed).toContain('accounts');
  });

  it('need a way to be reached, and share no email', async () => {
    const staff = await addPerson('travel_staff');
    expect(await refusalOf(() => addCustomer(staff, { ...details(), email: '', phone: '' }))).toMatch(/be reached/);
    const taken = details();
    const customerId = await addCustomer(staff, taken);
    expect(await refusalOf(() => addCustomer(staff, { ...details(), email: taken.email.toUpperCase() }))).toMatch(/already uses/);
    const other = await addOne();
    expect(await refusalOf(() => editCustomer(staff, { ...taken, customerId: other }))).toMatch(/already uses/);
    expect(await refusalOf(() => editCustomer(staff, { ...details(), customerId: 999_999 }))).toMatch(/does not exist/);
    expect(customerId).toBeGreaterThan(0);
  });

  it('are checked again when they sign up while staff edit them', async () => {
    const staff = await addPerson('travel_staff');
    const known = details();
    const customerId = await addCustomer(staff, known);
    const person = await addPerson('manager');
    const refusal = await whileChanging(sql`UPDATE customers SET account_id = ${person.accountId} WHERE id = ${customerId}`, () =>
      editCustomer(staff, { ...known, customerId, email: 'other@islaya.example' }),
    );
    expect(refusal).toMatch(/stays as it is/);
  });

  it('are written to the trail with the values they had before', async () => {
    const customer = await addPerson('customer');
    await whileChanging(sql`UPDATE customers SET phone = '0900 000 1111' WHERE id = ${customer.customerId}`, () =>
      editOwnProfile(customer, { phone: '0900 000 2222', address: '' }),
    );
    const { rows } = await database().execute(sql`SELECT changes FROM audit_entries ORDER BY id DESC LIMIT 1`);
    expect(String(rows[0]?.changes)).toContain('0900 000 1111');
  });

  it('are online only with an account that is open, and keep their email either way', async () => {
    const staff = await addPerson('travel_staff');
    const [open, closed] = [await addPerson('customer'), await addPerson('customer', 'inactive')];
    const walkIn = await addOne();
    const ids = [open.customerId, closed.customerId, walkIn];
    const asked = await customersByIds(database(), ids);
    expect(ids.map((id) => asked.get(id)?.online)).toEqual([true, false, false]);
    expect(await Promise.all(ids.map(async (id) => (await findCustomer(staff, id))?.online))).toEqual([true, false, false]);
    const listed = (await listCustomers(staff, { search: closed.email })).customers;
    expect(listed.map(({ id, online }) => [id, online])).toEqual([[closed.customerId, false]]);
    expect(await refusalOf(() => editCustomer(staff, { ...details(), customerId: closed.customerId }))).toMatch(/stays as it is/);
  });

  it('can be asked for by other modules', async () => {
    const customer = await addPerson('customer');
    expect((await customerOf(database(), customer)).id).toBe(customer.customerId);
    expect(await refusalOf(async () => customerOf(database(), await addPerson('manager')))).toMatch(/only for customers/);
    expect((await customersByIds(database(), [customer.customerId, 0])).size).toBe(1);
    expect((await customersByIds(database(), [])).size).toBe(0);
    expect(await customerIdsNamed(database(), customer.name)).toContain(customer.customerId);
    expect(await refusalOf(() => change((tx) => lockCustomer(tx, 999_999)))).toMatch(/does not exist/);
    let name = '';
    await whileChanging(sql`UPDATE customers SET name = 'Corrected Name' WHERE id = ${customer.customerId}`, async () => {
      name = (await change((tx) => lockCustomer(tx, customer.customerId))).name;
    });
    expect(name).toBe('Corrected Name');
  });
});
