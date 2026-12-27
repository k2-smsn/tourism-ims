import { bigint, date, pgEnum, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { TASK_KINDS } from '@/modules/catalog';

const number = (name: string) => bigint(name, { mode: 'number' });

export const orders = pgTable('service_orders', {
  id: number('id').primaryKey().generatedAlwaysAsIdentity(),
  bookingId: number('booking_id').notNull(),
  assignedTo: number('assigned_to'),
  status: pgEnum('order_status', ['open', 'on_hold', 'completed', 'cancelled'])().notNull().default('open'),
  holdReason: text('hold_reason'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const tasks = pgTable('order_tasks', {
  id: number('id').primaryKey().generatedAlwaysAsIdentity(),
  orderId: number('order_id').notNull(),
  kind: pgEnum('task_kind', TASK_KINDS)().notNull(),
  title: text().notNull(),
  dueOn: date('due_on').notNull(),
  status: pgEnum('task_status', ['to_do', 'done', 'skipped'])().notNull().default('to_do'),
  supplierId: number('supplier_id'),
  reference: text(),
  skipReason: text('skip_reason'),
});

export type Order = typeof orders.$inferSelect;
export type Task = typeof tasks.$inferSelect;
export type OrderState = 'unassigned' | 'assigned' | 'in_progress' | 'on_hold' | 'completed' | 'cancelled';
