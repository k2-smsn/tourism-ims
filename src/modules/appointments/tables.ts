import { bigint, boolean, date, integer, pgEnum, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

const number = (name: string) => bigint(name, { mode: 'number' });

export const appointments = pgTable('appointments', {
  id: number('id').primaryKey().generatedAlwaysAsIdentity(),
  customerId: number('customer_id').notNull(),
  day: date().notNull(),
  hour: integer().notNull(),
  topic: text().notNull(),
  status: pgEnum('appointment_status', ['pending', 'confirmed', 'completed', 'cancelled'])().notNull().default('pending'),
  staffId: number('staff_id'),
  moved: boolean().notNull().default(false),
  cancelReason: text('cancel_reason'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export type Appointment = typeof appointments.$inferSelect;
export type AppointmentStatus = Appointment['status'];
