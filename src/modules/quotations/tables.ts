import { bigint, date, integer, pgEnum, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

const number = (name: string) => bigint(name, { mode: 'number' });

export const quotations = pgTable('quotations', {
  id: number('id').primaryKey().generatedAlwaysAsIdentity(),
  customerId: number('customer_id').notNull(),
  serviceId: number('service_id').notNull(),
  startsOn: date('starts_on').notNull(),
  endsOn: date('ends_on').notNull(),
  people: integer().notNull(),
  // Empty some time after the trip, or after the quotation was declined.
  wishes: text(),
  status: pgEnum('quotation_status', ['requested', 'sent', 'accepted', 'declined'])().notNull().default('requested'),
  plan: text(),
  amount: number('amount'),
  validUntil: timestamp('valid_until', { withTimezone: true }),
  bookingId: number('booking_id'),
  declineReason: text('decline_reason'),
  declinedAt: timestamp('declined_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export type Quotation = typeof quotations.$inferSelect;
export type QuotationState = Quotation['status'] | 'expired';
