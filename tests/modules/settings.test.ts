import { describe, expect, it } from 'vitest';
import * as settings from '@/modules/settings';
import { changeSetting, listSettings, readSettings } from '@/modules/settings';
import { attackActions, fitsText } from '../support/attacks';
import { addPerson, outcomeOf, refusalOf, rows, whileChanging } from '../support/world';
import { sql } from 'drizzle-orm';

let number = 0;

attackActions(
  'settings',
  settings,
  {
    listSettings: { run: listSettings, who: ['administrator'], good: () => ({}), changes: [] },
    changeSetting: {
      run: changeSetting,
      who: ['administrator'],
      good: () => ({ key: 'officeAddress', value: `${(number += 1)} Amihan Street` }),
      changes: ['settings'],
      accepts: { value: fitsText(200) },
    },
  },
  ['readSettings'],
);

describe('settings', () => {
  it('start with a value for each one, and each value fits its own rule', async () => {
    const administrator = await addPerson('administrator');
    for (const { key, value } of await listSettings(administrator)) {
      expect((await outcomeOf(() => changeSetting(administrator, { key, value }))).refusal, key).toBeNull();
    }
    expect((await readSettings()).rescheduleFee).toBe(50_000);
  });

  it('change one at a time', async () => {
    const administrator = await addPerson('administrator');
    const before = await readSettings();
    await changeSetting(administrator, { key: 'holdHours', value: '24' });
    expect(await readSettings()).toEqual({ ...before, holdHours: 24 });
    const again = await outcomeOf(() => changeSetting(administrator, { key: 'holdHours', value: ' 24 ' }));
    expect(again.changed).toEqual([]);
  });

  it('name the value that was really there before, also when two people change it at once', async () => {
    const administrator = await addPerson('administrator');
    await changeSetting(administrator, { key: 'officePhone', value: '0900 555 0001' });
    const change = sql`WITH held AS MATERIALIZED (SELECT pg_advisory_xact_lock(hashtextextended('setting officePhone', 0)))
      UPDATE settings SET value = '0900 555 0002' FROM held WHERE key = 'officePhone'`;
    await whileChanging(change, () => changeSetting(administrator, { key: 'officePhone', value: '0900 555 0003' }));
    const [entry] = await rows<{ changes: unknown }>(sql`SELECT changes FROM audit_entries ORDER BY id DESC LIMIT 1`);
    expect(JSON.stringify(entry?.changes)).toMatch(/0900 555 0002.*0900 555 0003/);
  });

  it('refuse a value that would break the work', async () => {
    const administrator = await addPerson('administrator');
    for (const { key, value } of [
      { key: 'holdHours', value: '0' }, { key: 'holdHours', value: '169' }, { key: 'holdHours', value: '1.5' },
      { key: 'balanceDueDays', value: '0' }, { key: 'balanceDueDays', value: '61' }, { key: 'rescheduleFee', value: '-1' },
      { key: 'rescheduleFee', value: '10000.01' }, { key: 'rescheduleFee', value: '1.005' }, { key: 'officeEmail', value: 'office' },
      { key: 'officePhone', value: 'call us' }, { key: 'officeAddress', value: 'a\nb' }, { key: 'toString', value: '1' },
    ]) {
      await refusalOf(() => changeSetting(administrator, { key, value }));
    }
  });

  it('keep the lines of a longer text', async () => {
    const administrator = await addPerson('administrator');
    await changeSetting(administrator, { key: 'paymentInstructions', value: 'Example Bank\r\nAccount 1\r\n' });
    expect((await readSettings()).paymentInstructions).toBe('Example Bank\nAccount 1');
    expect(await rows(sql`SELECT 1 FROM settings WHERE key = 'paymentInstructions'`)).toHaveLength(1);
  });
});
