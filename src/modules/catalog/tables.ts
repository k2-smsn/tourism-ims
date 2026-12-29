import { bigint, boolean, integer, pgEnum, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

export const SERVICE_KINDS = ['scheduled', 'any_date', 'on_request'] as const;
export const SCENES = ['beach', 'sea', 'mountain', 'city', 'temples'] as const;
export const DOCUMENTS = ['id', 'passport', 'visa'] as const;
export const TASK_KINDS = ['reservation', 'preparation'] as const;

export type ServiceKind = (typeof SERVICE_KINDS)[number];
export type Scene = (typeof SCENES)[number];
export type DocumentKind = (typeof DOCUMENTS)[number];
export type TaskKind = (typeof TASK_KINDS)[number];

// How a document is called inside a sentence.
export const documentWords: Record<DocumentKind, string> = { id: 'ID', passport: 'passport', visa: 'visa' };

const id = () => bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity();

export const services = pgTable('services', {
  id: id(),
  name: text().notNull(),
  kind: pgEnum('service_kind', SERVICE_KINDS)().notNull(),
  place: text().notNull(),
  scene: text().$type<Scene>().notNull(),
  summary: text().notNull(),
  description: text().notNull(),
  days: integer().notNull(),
  price: bigint({ mode: 'number' }),
  downPaymentPercent: integer('down_payment_percent').notNull(),
  documents: text().array().$type<DocumentKind[]>().notNull(),
  published: boolean().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const serviceTasks = pgTable('service_tasks', {
  id: id(),
  serviceId: bigint('service_id', { mode: 'number' }).notNull(),
  kind: pgEnum('task_kind', TASK_KINDS)().notNull(),
  title: text().notNull(),
  daysBefore: integer('days_before').notNull(),
});

export type Service = typeof services.$inferSelect;
export type ServiceTask = typeof serviceTasks.$inferSelect;
