import { bigint, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

export const customers = pgTable('customers', {
  id: bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
  accountId: bigint('account_id', { mode: 'number' }),
  name: text().notNull(),
  email: text(),
  phone: text(),
  address: text(),
  // Written by travel staff for each other. The customer never sees it.
  note: text(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export type CustomerRow = typeof customers.$inferSelect;

export interface Customer extends CustomerRow {
  // Has an account that is open, and so sends payments, travelers and answers there. Staff do this only for somebody who
  // is not online.
  online: boolean;
}
