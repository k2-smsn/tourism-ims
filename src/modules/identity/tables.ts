import { bigint, pgEnum, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import type { Role } from '@/modules/access';

export const accountStatus = pgEnum('account_status', ['invited', 'active', 'inactive']);
export const linkPurpose = pgEnum('link_purpose', ['sign_up', 'choose_password']);

const id = () => bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity();
const time = (name: string) => timestamp(name, { withTimezone: true });

export const accounts = pgTable('accounts', {
  id: id(),
  email: text().notNull(),
  name: text().notNull(),
  role: text().$type<Role>().notNull(),
  status: accountStatus().notNull(),
  passwordHash: text('password_hash'),
  lastSignInAt: time('last_sign_in_at'),
  createdAt: time('created_at').notNull().defaultNow(),
});

export const sessions = pgTable('sessions', {
  codeHash: text('code_hash').primaryKey(),
  accountId: bigint('account_id', { mode: 'number' }).notNull(),
  createdAt: time('created_at').notNull().defaultNow(),
  lastSeenAt: time('last_seen_at').notNull().defaultNow(),
});

export const accountLinks = pgTable('account_links', {
  id: id(),
  codeHash: text('code_hash').notNull(),
  purpose: linkPurpose().notNull(),
  email: text().notNull(),
  accountId: bigint('account_id', { mode: 'number' }),
  expiresAt: time('expires_at').notNull(),
  usedAt: time('used_at'),
  createdAt: time('created_at').notNull().defaultNow(),
});

export const attempts = pgTable('attempts', {
  id: id(),
  kind: text().$type<'password' | 'link'>().notNull(),
  emailHash: text('email_hash').notNull(),
  address: text().notNull(),
  createdAt: time('created_at').notNull().defaultNow(),
});
