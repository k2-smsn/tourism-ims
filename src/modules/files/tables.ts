import { pgTable, text, timestamp } from 'drizzle-orm/pg-core';

export const files = pgTable('files', {
  key: text().primaryKey(),
  // Empty while a record points to the file.
  unusedSince: timestamp('unused_since', { withTimezone: true }),
});
