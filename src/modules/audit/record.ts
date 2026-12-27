import { createHash } from 'node:crypto';
import { asc, gt } from 'drizzle-orm';
import { database, type Change } from '@/platform/database';
import { auditEntries, auditTip } from './tables';

export interface Person {
  accountId: number | null;
  name: string;
  role: string;
  address: string | null;
}

// Work that no person started, such as a scheduled job.
export const theSystem: Person = { accountId: null, name: 'System', role: 'system', address: null };

type Values = Record<string, string | number | boolean | null>;

export interface Entry {
  action: string;
  subject: string;
  subjectId?: number;
  summary: string;
  // Values before and after a change. Only the ones that differ are kept.
  before?: Values;
  after?: Values;
  // Fields whose change is recorded without the values, such as a passport number.
  hidden?: string[];
}

type Row = typeof auditEntries.$inferInsert;

function markOf(row: Row): string {
  const content = [
    row.previousMark, row.happenedAt.toISOString(), row.accountId ?? null, row.person, row.role, row.address ?? null,
    row.action, row.subject, row.subjectId ?? null, row.summary, row.changes ?? null,
  ];
  return createHash('sha256').update(JSON.stringify(content)).digest('hex');
}

function changesIn({ before = {}, after = {}, hidden = [] }: Entry): string | null {
  const changed = Object.keys(after).filter((field) => (before[field] ?? null) !== (after[field] ?? null));
  if (changed.length === 0) return null;
  const shown = (field: string, value: Values[string] | undefined) =>
    hidden.includes(field) && value != null ? '(private)' : (value ?? null);
  return JSON.stringify(
    changed.map((field) => ({ field, from: shown(field, before[field]), to: shown(field, after[field]) })),
  );
}

const waiting = new WeakMap<Change, { who: Person; entry: Entry }[]>();

// Adds an entry to the change it describes. The entries are written as the last step, because the newest mark is
// locked until the change is saved and other people would have to wait for it.
export function record(tx: Change, who: Person, entry: Entry): void {
  const queue = waiting.get(tx);
  if (queue) {
    queue.push({ who, entry });
    return;
  }
  const entries = [{ who, entry }];
  waiting.set(tx, entries);
  tx.beforeSaving(() => write(tx, entries));
}

async function write(tx: Change, entries: { who: Person; entry: Entry }[]): Promise<void> {
  const [tip] = await tx.select().from(auditTip).for('update');
  if (!tip) throw new Error('The newest audit mark is missing.');
  let previousMark = tip.mark;
  for (const { who, entry } of entries) {
    const row: Row = {
      happenedAt: new Date(),
      accountId: who.accountId,
      person: who.name,
      role: who.role,
      address: who.address,
      action: entry.action,
      subject: entry.subject,
      subjectId: entry.subjectId ?? null,
      summary: entry.summary,
      changes: changesIn(entry),
      previousMark,
      mark: '',
    };
    row.mark = markOf(row);
    await tx.insert(auditEntries).values(row);
    previousMark = row.mark;
  }
  await tx.update(auditTip).set({ mark: previousMark });
}

const ROWS_AT_ONCE = 1000;

// Computes every mark again. Returns null when the trail is whole, or a sentence about the first problem.
export async function findTampering(): Promise<string | null> {
  const [tip] = await database().select().from(auditTip);
  let previousMark = 'start';
  let lastId = 0;
  for (;;) {
    const rows = await database()
      .select()
      .from(auditEntries)
      .where(gt(auditEntries.id, lastId))
      .orderBy(asc(auditEntries.id))
      .limit(ROWS_AT_ONCE);
    for (const row of rows) {
      if (row.previousMark !== previousMark) return `Entries before number ${row.id} were deleted or changed.`;
      if (markOf(row) !== row.mark) return `Entry number ${row.id} was changed after it was written.`;
      previousMark = row.mark;
      lastId = row.id;
      // Entries written after the check began are not part of it.
      if (previousMark === tip?.mark) return null;
    }
    if (rows.length < ROWS_AT_ONCE) break;
  }
  return tip?.mark === previousMark ? null : 'The newest entries were deleted.';
}
