import { bigint, date, integer, pgEnum, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

export const BOOKING_STATUSES = ['pending', 'confirmed', 'completed', 'cancelled'] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

const number = (name: string) => bigint(name, { mode: 'number' });
const time = (name: string) => timestamp(name, { withTimezone: true }).notNull();

export const bookings = pgTable('bookings', {
  id: number('id').primaryKey().generatedAlwaysAsIdentity(),
  customerId: number('customer_id').notNull(),
  serviceId: number('service_id').notNull(),
  departureId: number('departure_id'),
  invoiceId: number('invoice_id').notNull(),
  startsOn: date('starts_on').notNull(),
  endsOn: date('ends_on').notNull(),
  people: integer().notNull(),
  status: pgEnum('booking_status', BOOKING_STATUSES)().notNull().default('pending'),
  heldUntil: time('held_until'),
  movedFrom: date('moved_from'),
  note: text(),
  cancelReason: text('cancel_reason'),
  cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
  createdAt: time('created_at').defaultNow(),
});

export const requests = pgTable('change_requests', {
  id: number('id').primaryKey().generatedAlwaysAsIdentity(),
  bookingId: number('booking_id').notNull(),
  kind: pgEnum('request_kind', ['move', 'cancel'])().notNull(),
  startsOn: date('starts_on'),
  departureId: number('departure_id'),
  reason: text().notNull(),
  status: pgEnum('request_status', ['pending', 'approved', 'rejected'])().notNull().default('pending'),
  answer: text(),
  createdAt: time('created_at').defaultNow(),
});

export type Booking = typeof bookings.$inferSelect;
export type ChangeRequest = typeof requests.$inferSelect;
