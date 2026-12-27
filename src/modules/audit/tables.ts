import { bigint, boolean, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

export const auditEntries = pgTable('audit_entries', {
  id: bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
  happenedAt: timestamp('happened_at', { withTimezone: true }).notNull(),
  accountId: bigint('account_id', { mode: 'number' }),
  person: text().notNull(),
  role: text().notNull(),
  address: text(),
  action: text().notNull(),
  subject: text().notNull(),
  subjectId: bigint('subject_id', { mode: 'number' }),
  summary: text().notNull(),
  changes: text(),
  previousMark: text('previous_mark').notNull(),
  mark: text().notNull(),
});

export const auditTip = pgTable('audit_tip', {
  single: boolean().primaryKey().default(true),
  mark: text().notNull(),
});
