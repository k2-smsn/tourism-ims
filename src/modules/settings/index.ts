import { eq, sql } from 'drizzle-orm';
import { pgTable, text } from 'drizzle-orm/pg-core';
import { requirePermission, type Actor } from '@/modules/access';
import { record } from '@/modules/audit';
import { announce } from '@/modules/events';
import { change, database, type Queries } from '@/platform/database';
import { readChoice, readEmail, readLines, readMoney, readPhone, readText, readWhole } from '@/platform/input';

// Values the business can change without a new version of the app. `initial` is written the way a person types it.
const SETTINGS = {
  officeAddress: {
    label: 'Office address',
    initial: '12 Amihan Street, Bayview, Example City',
    read: (value: unknown) => readText(value, 'value', 'address', 200),
  },
  officePhone: { label: 'Office phone', initial: '0900 000 0000', read: (value: unknown) => readPhone(value, 'value') },
  officeEmail: { label: 'Office email', initial: 'hello@islaya.example', read: (value: unknown) => readEmail(value, 'value') },
  officeHours: {
    label: 'Office hours, as customers read them',
    initial: 'Monday to Saturday, 9:00 AM to 5:00 PM',
    read: (value: unknown) => readText(value, 'value', 'office hours', 200),
  },
  paymentInstructions: {
    label: 'Where customers send money',
    initial: 'Example Bank\nIslaya Travel\nAccount 0000 0000 0000',
    read: (value: unknown) => readLines(value, 'value', 'instructions', 1000),
    lines: true,
  },
  holdHours: {
    label: 'Hours that seats are held without a payment',
    initial: '48',
    read: (value: unknown) => readWhole(value, 'value', 'hours', 1, 168),
  },
  balanceDueDays: {
    label: 'Days before travel when the balance is due',
    initial: '15',
    read: (value: unknown) => readWhole(value, 'value', 'days', 1, 60),
  },
  rescheduleFee: {
    label: 'Fee for moving a trip, in pesos',
    initial: '500',
    read: (value: unknown) => readMoney(value, 'value', 'fee', 0, 1_000_000),
  },
} as const satisfies Record<string, { label: string; initial: string; read: (value: unknown) => string | number; lines?: boolean }>;

type Key = keyof typeof SETTINGS;
const keys = Object.keys(SETTINGS) as Key[];
export type Settings = { [Name in Key]: ReturnType<(typeof SETTINGS)[Name]['read']> };

const settings = pgTable('settings', { key: text().primaryKey(), value: text().notNull() });

async function written(from: Queries): Promise<Record<Key, string>> {
  const rows = await from.select().from(settings);
  return Object.fromEntries(
    keys.map((key) => [key, rows.find((row) => row.key === key)?.value ?? SETTINGS[key].initial]),
  ) as Record<Key, string>;
}

// The current values. Nothing here is private, so everybody can read them. A change reads them through its own connection.
export async function readSettings(from: Queries = database()): Promise<Settings> {
  const values = await written(from);
  return Object.fromEntries(keys.map((key) => [key, SETTINGS[key].read(values[key])])) as Settings;
}

export interface SettingRow {
  key: Key;
  label: string;
  value: string;
  lines: boolean;
}

export async function listSettings(actor: Actor): Promise<SettingRow[]> {
  requirePermission(actor, 'settings.manage');
  const values = await written(database());
  return keys.map((key) => ({ key, label: SETTINGS[key].label, value: values[key], lines: 'lines' in SETTINGS[key] }));
}

// Changes one setting. Work that is already going on keeps the value it started with.
export async function changeSetting(actor: Actor, input: { key: unknown; value: unknown }): Promise<void> {
  requirePermission(actor, 'settings.manage');
  const key = readChoice(input.key, keys, 'key', 'setting');
  SETTINGS[key].read(input.value);
  const value = String(input.value).replaceAll('\r\n', '\n').trim();
  await change(async (tx) => {
    // One change of a setting at a time, so the trail names the value that was really there before. There may be no row to
    // hold, because the first value is written in the code.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`setting ${key}`}, 0))`);
    const [row] = await tx.select().from(settings).where(eq(settings.key, key));
    const before = row?.value ?? SETTINGS[key].initial;
    if (before === value) return;
    await tx.insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value } });
    record(tx, actor, {
      action: 'Change setting',
      subject: 'Settings',
      summary: SETTINGS[key].label,
      before: { value: before },
      after: { value },
    });
    await announce(tx, actor, 'offer changed', {});
  });
}
