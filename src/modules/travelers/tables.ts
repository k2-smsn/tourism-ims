import { bigint, date, pgEnum, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import type { DocumentKind } from '@/modules/catalog';

const number = (name: string) => bigint(name, { mode: 'number' });
const time = (name: string) => timestamp(name, { withTimezone: true }).notNull().defaultNow();

export const travelers = pgTable('travelers', {
  id: number('id').primaryKey().generatedAlwaysAsIdentity(),
  bookingId: number('booking_id').notNull(),
  name: text().notNull(),
  // This and everything below it is deleted some time after the trip.
  birthdate: date(),
  passportNumber: text('passport_number'),
  passportExpiresOn: date('passport_expires_on'),
  needs: text(),
  emergencyContact: text('emergency_contact'),
  createdAt: time('created_at'),
});

export const documents = pgTable('traveler_documents', {
  id: number('id').primaryKey().generatedAlwaysAsIdentity(),
  travelerId: number('traveler_id').notNull(),
  kind: text().$type<DocumentKind>().notNull(),
  fileKey: text('file_key').notNull(),
  status: pgEnum('document_status', ['pending', 'verified', 'rejected'])().notNull().default('pending'),
  reason: text(),
  sentAt: time('sent_at'),
});

export type Traveler = typeof travelers.$inferSelect;
// Where the file is stored stays inside this module.
export type TravelDocument = Omit<typeof documents.$inferSelect, 'fileKey'>;
