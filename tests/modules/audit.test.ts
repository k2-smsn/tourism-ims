import { sql } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { findTampering, record, theSystem } from '@/modules/audit';
import { change, database } from '@/platform/database';
import { outcomeOf, rows } from '../support/world';

const add = (summary: string) =>
  change(async (tx) => record(tx, theSystem, { action: 'Test', subject: 'Tests', summary }));

describe('audit trail', () => {
  beforeAll(async () => {
    for (const summary of ['one', 'two', 'three']) await add(summary);
  });

  it('writes only to its own tables', async () => {
    expect((await outcomeOf(() => add('four'))).changed).toEqual(['audit_entries', 'audit_tip']);
    expect(await findTampering()).toBeNull();
  });

  it('keeps only the values that changed, and hides private ones', async () => {
    await change(async (tx) =>
      record(tx, theSystem, {
        action: 'Test',
        subject: 'Tests',
        summary: 'values',
        before: { city: 'Vigan', passport: 'P1234567', phone: null },
        after: { city: 'Vigan', passport: 'P7654321', phone: '0900 000 0000' },
        hidden: ['passport'],
      }),
    );
    const [entry] = await rows<{ changes: string }>(sql`SELECT changes FROM audit_entries WHERE summary = 'values'`);
    expect(JSON.parse(entry?.changes ?? '')).toEqual([
      { field: 'passport', from: '(private)', to: '(private)' },
      { field: 'phone', from: null, to: '0900 000 0000' },
    ]);
  });

  it('writes nothing when the change it belongs to fails', async () => {
    const { changed } = await outcomeOf(async () => {
      await change(async (tx) => {
        record(tx, theSystem, { action: 'Test', subject: 'Tests', summary: 'lost' });
        await tx.execute(sql`INSERT INTO withheld_permissions VALUES ('manager', 'x')`);
        throw new Error('broken halfway');
      }).catch(() => {});
    });
    expect(changed).toEqual([]);
  });

  it('stays whole when many people write at the same moment', async () => {
    await Promise.all(Array.from({ length: 20 }, (_, number) => add(`together ${number}`)));
    expect(await findTampering()).toBeNull();
  });

  it.each([
    sql`UPDATE audit_entries SET summary = 'changed'`,
    sql`DELETE FROM audit_entries`,
    sql`TRUNCATE audit_entries`,
  ])('refuses to change or delete an entry', async (statement) => {
    await expect(database().execute(statement)).rejects.toThrow();
    // The owner of the tables has every right, and is stopped by the table itself.
    await expect(rows(statement)).rejects.toThrow(/Audit entries are never/);
    expect(await findTampering()).toBeNull();
  });

  it('finds a change made around the system', async () => {
    const around = async (statement: ReturnType<typeof sql>) => {
      await rows(sql`ALTER TABLE audit_entries DISABLE TRIGGER USER`);
      await rows(statement);
      await rows(sql`ALTER TABLE audit_entries ENABLE TRIGGER USER`);
      return findTampering();
    };
    const [newest] = await rows<{ id: string }>(sql`SELECT max(id) AS id FROM audit_entries`);
    expect(await around(sql`DELETE FROM audit_entries WHERE id = ${newest?.id}`)).toMatch(/newest entries/);
    expect(await around(sql`UPDATE audit_entries SET summary = 'nicer' WHERE id = 2`)).toMatch(/number 2 was changed/);
    expect(await around(sql`DELETE FROM audit_entries WHERE id = 1`)).toMatch(/before number 2/);
  });
});
