import { bigint, date, integer, pgEnum, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

export const DEPARTURE_STATUSES = ['open', 'closed', 'completed', 'cancelled'] as const;
export type DepartureStatus = (typeof DEPARTURE_STATUSES)[number];
// A departure that is neither over nor cancelled.
export const PLANNED_STATUSES = ['open', 'closed'] as const satisfies readonly DepartureStatus[];

const number = (name: string) => bigint(name, { mode: 'number' });
const time = (name: string) => timestamp(name, { withTimezone: true }).notNull().defaultNow();

export const departures = pgTable('departures', {
  id: number('id').primaryKey().generatedAlwaysAsIdentity(),
  serviceId: number('service_id').notNull(),
  startsOn: date('starts_on').notNull(),
  endsOn: date('ends_on').notNull(),
  seats: integer().notNull(),
  seatsTaken: integer('seats_taken').notNull().default(0),
  guideId: number('guide_id'),
  status: pgEnum('departure_status', DEPARTURE_STATUSES)().notNull().default('open'),
  cancelReason: text('cancel_reason'),
  createdAt: time('created_at'),
});

export const messages = pgTable('departure_messages', {
  id: number('id').primaryKey().generatedAlwaysAsIdentity(),
  departureId: number('departure_id').notNull(),
  author: text().notNull(),
  text: text().notNull(),
  sentAt: time('sent_at'),
});

export type Departure = typeof departures.$inferSelect;
export type GroupMessage = typeof messages.$inferSelect;
