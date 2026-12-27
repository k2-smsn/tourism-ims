import { describe, expect, it } from 'vitest';
import { ROLES, type Actor, type Role } from '@/modules/access';
import { findTampering } from '@/modules/audit';
import { addPerson, outcomeOf } from './world';

type Input = Record<string, unknown>;

export interface Action {
  run(actor: Actor, input: never): Promise<unknown>;
  // The roles whose job this is. Every other role has to be refused.
  who: readonly Role[];
  // Makes a fresh input that has to be accepted from this person.
  good(actor: Actor): Promise<Input> | Input;
  // Every table that changes, besides the audit trail. Empty for an action that only reads.
  changes: readonly string[];
  // Fields where an empty value is allowed, or where some of the wrong values below are fine.
  optional?: readonly string[];
  accepts?: Record<string, (value: unknown) => boolean>;
  // Set for an action that leaves no audit entry.
  quiet?: boolean;
}

const AUDIT = ['audit_entries', 'audit_tip'];

export const WRONG_VALUES: unknown[] = [
  undefined, null, '', '   ', 'x'.repeat(10_000), '0', '-1', '1.5', '1e3', 'NaN', '999999999', '99999999999999999999999',
  0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, true, false, [], ['1'], {}, { id: 1 }, 'a\u0000b', '\ud800',
  '<script>alert(1)</script>', "' OR 1=1 --", '\n', '٣',
];

// Some of the values above are fine for a name or a password, because people may choose them.
export const fitsName = (value: unknown) => value === 'NaN';
export const fitsPassword = (value: unknown) =>
  value === '<script>alert(1)</script>' || value === "' OR 1=1 --";

// Free text may say almost anything, as long as it is not too long.
export const fitsText = (longest: number) => (value: unknown) =>
  typeof value === 'string' && value.trim() !== '' && value.length <= longest && value.isWellFormed() && !value.includes('\u0000');
export const madeUpId = (value: unknown) => value === '999999999';

const described = (value: unknown) =>
  typeof value === 'string' && value.length > 40 ? `${value.length} characters` : `${typeof value} ${String(JSON.stringify(value))}`;

// Runs the attacks that are the same for every action of every module.
export function attackActions(module: string, exported: object, actions: Record<string, Action>, others: readonly string[]) {
  describe(`${module}: every action`, () => {
    it('is attacked here, or named as something that is not an action', () => {
      const functions = Object.entries(exported)
        .filter(([, value]) => typeof value === 'function')
        .map(([name]) => name);
      expect(functions.sort()).toEqual([...Object.keys(actions), ...others].sort());
    });

    for (const [name, action] of Object.entries(actions)) {
      const expected = action.changes.length === 0 ? [] : [...action.changes, ...(action.quiet ? [] : AUDIT)].sort();

      describe(name, () => {
        it.each(action.who)('works for %s and changes nothing else', async (role) => {
          const actor = await addPerson(role);
          const input = await action.good(actor);
          const { refusal, changed } = await outcomeOf(() => action.run(actor, input as never));
          expect(refusal).toBeNull();
          expect(changed).toEqual(expected);
        });

        const wrong = ROLES.filter((role) => !action.who.includes(role));
        if (wrong.length > 0) {
          it('is refused for every other role', async () => {
            const right = await addPerson(action.who[0] ?? 'administrator');
            const input = await action.good(right);
            for (const role of wrong) {
              const actor = await addPerson(role);
              const { refusal, changed } = await outcomeOf(() => action.run(actor, input as never));
              expect(refusal, role).not.toBeNull();
              expect(changed, role).toEqual([]);
            }
            const { refusal } = await outcomeOf(() => action.run(right, input as never));
            expect(refusal, 'the same input from the right person').toBeNull();
          });
        }

        it('is refused for the right person when the permission is taken away', async () => {
          const actor = await addPerson(action.who[0] ?? 'administrator');
          const input = await action.good(actor);
          const { refusal, changed } = await outcomeOf(() => action.run({ ...actor, permissions: new Set() }, input as never));
          expect(refusal).toMatch(/your role does not include/i);
          expect(changed).toEqual([]);
        });

        it('refuses every wrong value with a message', async () => {
          const actor = await addPerson(action.who[0] ?? 'administrator');
          const good = await action.good(actor);
          for (const field of Object.keys(good)) {
            for (const value of WRONG_VALUES) {
              const blank = value === undefined || value === null || (typeof value === 'string' && value.trim() === '');
              if (blank && action.optional?.includes(field)) continue;
              if (action.accepts?.[field]?.(value)) continue;
              const { refusal, changed } = await outcomeOf(() => action.run(actor, { ...good, [field]: value } as never));
              const what = `${field} as ${described(value)}`;
              expect(refusal, what).not.toBeNull();
              expect(changed, what).toEqual([]);
            }
          }
        });
      });
    }

    it('leaves an audit trail that is whole', async () => {
      expect(await findTampering()).toBeNull();
    });
  });
}
