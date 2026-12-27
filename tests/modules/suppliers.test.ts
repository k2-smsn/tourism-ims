import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import * as suppliers from '@/modules/suppliers';
import { addSupplier, editSupplier, findSupplier, listSuppliers, openSupplier, openSuppliers, setSupplierOpen, suppliersByIds } from '@/modules/suppliers';
import { database } from '@/platform/database';
import { attackActions, fitsName, fitsText, madeUpId } from '../support/attacks';
import { addSupplierFor } from '../support/shop';
import { addPerson, one, refusalOf, whileChanging, type TestPerson } from '../support/world';

let desk: Promise<TestPerson> | undefined;
const staff = () => (desk ??= addPerson('travel_staff'));
let number = 0;
const details = () => ({
  name: `Harbour Vans ${(number += 1)}`, kind: 'transport', contact: 'Rico Tan', phone: '0900 555 0133', email: 'vans@suppliers.example', note: 'Call first',
});
const optional = ['contact', 'phone', 'email', 'note'];
const accepts = { phone: madeUpId, name: fitsText(120), contact: fitsName, note: fitsText(1000) };

attackActions(
  'suppliers',
  suppliers,
  {
    listSuppliers: { run: listSuppliers, who: ['manager', 'travel_staff'], good: () => ({}), changes: [] },
    findSupplier: {
      run: (actor, input: { supplierId: unknown }) => findSupplier(actor, input.supplierId),
      who: ['manager', 'travel_staff'],
      good: async () => ({ supplierId: await addSupplierFor(await staff()) }),
      changes: [],
      accepts: { supplierId: madeUpId },
    },
    addSupplier: { run: addSupplier, who: ['travel_staff'], good: details, changes: ['suppliers'], optional, accepts },
    editSupplier: {
      run: editSupplier,
      who: ['travel_staff'],
      good: async () => ({ ...details(), supplierId: await addSupplierFor(await staff()) }),
      changes: ['suppliers'],
      optional,
      accepts,
    },
    setSupplierOpen: {
      run: setSupplierOpen,
      who: ['travel_staff'],
      good: async () => ({ supplierId: await addSupplierFor(await staff()), open: 'no' }),
      changes: ['suppliers'],
    },
  },
  ['openSupplier', 'openSuppliers', 'suppliersByIds'],
);

describe('a supplier', () => {
  it('has a name of its own, in any writing', async () => {
    const person = await staff();
    const input = details();
    const id = await addSupplier(person, input);
    expect(await refusalOf(() => addSupplier(person, { ...details(), name: input.name.toUpperCase() }))).toMatch(/exists already/);
    const other = await addSupplierFor(person);
    expect(await refusalOf(() => editSupplier(person, { ...details(), name: input.name, supplierId: other }))).toMatch(/exists already/);
    await editSupplier(person, { ...input, supplierId: id, note: '' });
    expect(await findSupplier(person, id)).toMatchObject({ name: input.name, note: null });
  });

  it('is closed and opened again, and is only for new work while it is open', async () => {
    const person = await staff();
    const supplierId = await addSupplierFor(person);
    expect(await refusalOf(() => setSupplierOpen(person, { supplierId, open: 'yes' }))).toMatch(/already open/);
    await setSupplierOpen(person, { supplierId, open: 'no' });
    expect(await refusalOf(() => openSupplier(database(), supplierId))).toMatch(/that is open/);
    expect((await openSuppliers(database())).some(({ id }) => id === supplierId)).toBe(false);
    expect((await suppliersByIds(database(), [supplierId, null])).size).toBe(1);
    await setSupplierOpen(person, { supplierId, open: 'yes' });
    expect((await openSupplier(database(), supplierId)).id).toBe(supplierId);
  });

  it('is edited after a change that is going on, so the audit trail tells what was really there', async () => {
    const person = await staff();
    const supplierId = await addSupplierFor(person);
    await whileChanging(sql`UPDATE suppliers SET contact = 'Mina Cruz' WHERE id = ${supplierId}`, () => editSupplier(person, { ...details(), supplierId }));
    const entry = await one<{ changes: string }>(sql`SELECT e::text AS changes FROM audit_entries e WHERE action = 'Edit supplier' ORDER BY id DESC LIMIT 1`);
    expect(entry.changes).toContain('Mina Cruz');
  });

  it('is found by its name or contact', async () => {
    const person = await staff();
    const input = { ...details(), contact: 'Zenaida Cole' };
    const id = await addSupplier(person, input);
    for (const search of ['zenaida', input.name.toLowerCase()]) {
      expect((await listSuppliers(person, { search })).suppliers.some((one) => one.id === id), search).toBe(true);
    }
    expect((await listSuppliers(person, { search: '%' })).total).toBe(0);
  });
});
