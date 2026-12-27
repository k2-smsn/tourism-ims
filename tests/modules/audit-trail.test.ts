import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import * as trail from '@/modules/audit-trail';
import { checkAuditTrail, listAuditEntries } from '@/modules/audit-trail';
import { addCustomer, editCustomer } from '@/modules/customers';
import { database } from '@/platform/database';
import { attackActions } from '../support/attacks';
import { addPerson } from '../support/world';

attackActions(
  'audit trail',
  trail,
  {
    listAuditEntries: { run: listAuditEntries, who: ['administrator', 'manager'], good: () => ({}), changes: [] },
    checkAuditTrail: { run: checkAuditTrail, who: ['administrator', 'manager'], good: () => ({}), changes: [] },
  },
  [],
);

describe('audit trail', () => {
  it('shows the newest first, finds text and never shows a private value', async () => {
    const staff = await addPerson('travel_staff');
    const manager = await addPerson('manager');
    const details = { name: 'Lia Santos', email: '', phone: '0900 111 2222', address: '7 Private Road', note: 'Afraid of boats' };
    const customerId = await addCustomer(staff, details);
    await editCustomer(staff, { ...details, customerId, phone: '0900 333 4444', address: '8 Private Road', note: '' });
    const { entries, subjects, total } = await listAuditEntries(manager, { search: 'lia santos', subject: 'Customers' });
    expect(total).toBe(2);
    expect(subjects).toContain('Customers');
    expect(entries[0]?.action).toBe('Edit customer');
    expect(entries[0]?.changes.find(({ field }) => field === 'phone')?.to).toBe('0900 333 4444');
    expect(entries[0]?.changes.find(({ field }) => field === 'address')).toEqual({ field: 'address', from: '(private)', to: '(private)' });
    expect(JSON.stringify(entries)).not.toMatch(/Private Road|Afraid/);
    expect((await listAuditEntries(manager, { search: '%' })).total).toBe(0);
    expect((await listAuditEntries(manager, { subject: 'x\u0000' })).total).toBe(0);
  });

  it('says when an entry was changed around the system', async () => {
    const manager = await addPerson('manager');
    expect(await checkAuditTrail(manager)).toBeNull();
    await database().execute(sql`ALTER TABLE audit_entries DISABLE TRIGGER ALL`);
    await database().execute(sql`UPDATE audit_entries SET summary = 'Nothing happened' WHERE id = 1`);
    expect(await checkAuditTrail(manager)).toMatch(/number 1 was changed/);
  });
});
