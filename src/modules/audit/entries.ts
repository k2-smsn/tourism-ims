import { and, count, desc, eq, ilike, or, type SQL } from 'drizzle-orm';
import type { Queries } from '@/platform/database';
import { containing, pageOf, type Pages } from '@/platform/lists';
import { auditEntries } from './tables';

export interface FieldChange {
  field: string;
  from: string | number | boolean | null;
  to: string | number | boolean | null;
}

export interface EntryView {
  id: number;
  happenedAt: Date;
  person: string;
  role: string;
  address: string | null;
  action: string;
  subject: string;
  summary: string;
  changes: FieldChange[];
}

export async function readEntries(
  from: Queries,
  filter: { search?: string; subject?: string; page?: number },
): Promise<Pages & { entries: EntryView[]; subjects: string[] }> {
  const conditions: (SQL | undefined)[] = [];
  if (filter.subject) conditions.push(eq(auditEntries.subject, filter.subject.replaceAll('\u0000', '')));
  if (filter.search) {
    const text = containing(filter.search);
    conditions.push(or(ilike(auditEntries.summary, text), ilike(auditEntries.person, text), ilike(auditEntries.action, text)));
  }
  const where = and(...conditions);
  const [found] = await from.select({ total: count() }).from(auditEntries).where(where);
  const { limit, offset, ...place } = pageOf(found?.total ?? 0, filter.page);
  const rows = await from.select().from(auditEntries).where(where).orderBy(desc(auditEntries.id)).limit(limit).offset(offset);
  const subjects = await from.select({ subject: auditEntries.subject }).from(auditEntries).groupBy(auditEntries.subject).orderBy(auditEntries.subject);
  return {
    ...place,
    subjects: subjects.map((row) => row.subject),
    entries: rows.map(({ id, happenedAt, person, role, address, action, subject, summary, changes }) => ({
      id, happenedAt, person, role, address, action, subject, summary,
      changes: changes ? (JSON.parse(changes) as FieldChange[]) : [],
    })),
  };
}
