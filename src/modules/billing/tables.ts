import { bigint, date, pgEnum, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

const number = (name: string) => bigint(name, { mode: 'number' });
const id = () => number('id').primaryKey().generatedAlwaysAsIdentity();
const time = (name: string) => timestamp(name, { withTimezone: true });

export const invoices = pgTable('invoices', {
  id: id(),
  customerId: number('customer_id').notNull(),
  title: text().notNull(),
  status: pgEnum('invoice_status', ['open', 'cancelled'])().notNull().default('open'),
  downPayment: number('down_payment').notNull(),
  firstDueOn: date('first_due_on').notNull(),
  balanceDueOn: date('balance_due_on').notNull(),
  createdAt: time('created_at').notNull().defaultNow(),
});

export const lines = pgTable('invoice_lines', {
  id: id(),
  invoiceId: number('invoice_id').notNull(),
  label: text().notNull(),
  amount: number('amount').notNull(),
  createdAt: time('created_at').notNull().defaultNow(),
});

export const payments = pgTable('payments', {
  id: id(),
  invoiceId: number('invoice_id').notNull(),
  amount: number('amount').notNull(),
  source: text().notNull(),
  reference: text().notNull(),
  status: pgEnum('payment_status', ['waiting', 'settled', 'dropped'])().notNull(),
  createdAt: time('created_at').notNull().defaultNow(),
  settledAt: time('settled_at'),
});

export const refunds = pgTable('refunds', {
  id: id(),
  invoiceId: number('invoice_id').notNull(),
  amount: number('amount').notNull(),
  reason: text().notNull(),
  status: pgEnum('refund_status', ['pending', 'released', 'replaced'])().notNull().default('pending'),
  reference: text(),
  createdAt: time('created_at').notNull().defaultNow(),
  releasedAt: time('released_at'),
});

export type Invoice = typeof invoices.$inferSelect;
export type InvoiceLine = typeof lines.$inferSelect;
export type Payment = typeof payments.$inferSelect;
export type Refund = typeof refunds.$inferSelect;
