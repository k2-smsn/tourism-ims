import { bigint, integer, pgEnum, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

const number = (name: string) => bigint(name, { mode: 'number' });

export const notifications = pgTable('notifications', {
  id: number('id').primaryKey().generatedAlwaysAsIdentity(),
  accountId: number('account_id'),
  email: text(),
  title: text().notNull(),
  text: text().notNull(),
  path: text(),
  occasion: text(),
  readAt: timestamp('read_at', { withTimezone: true }),
  mailStatus: pgEnum('mail_status', ['none', 'waiting', 'sent', 'failed'])('mail_status').notNull().default('none'),
  mailTries: integer('mail_tries').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export type Notification = typeof notifications.$inferSelect;
