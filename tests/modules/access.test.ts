import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import * as access from '@/modules/access';
import { permissionKeys, PERMISSIONS, permissionsOf, requireOneOf, requirePermission, ROLES, setPermission, type Role } from '@/modules/access';
import { database } from '@/platform/database';
import { attackActions } from '../support/attacks';
import { addPerson, outcomeOf, refusalOf } from '../support/world';

const editable = permissionKeys.flatMap((permission) =>
  (PERMISSIONS[permission].roles as readonly Role[]).filter((role) => role !== 'administrator').map((role) => ({ role, permission })),
);

attackActions(
  'access',
  access,
  {
    listPermissions: { run: access.listPermissions, who: ['administrator'], good: () => ({}), changes: [] },
  },
  ['permissionsOf', 'requireOneOf', 'requirePermission', 'setPermission'],
);

describe('role permissions', () => {
  it('gives every role only what belongs to its job', async () => {
    for (const role of ROLES) {
      const own = permissionKeys.filter((key) => (PERMISSIONS[key].roles as readonly Role[]).includes(role));
      expect([...(await permissionsOf(role))]).toEqual(own);
    }
  });

  it('gives nobody more when the table is filled with every combination', async () => {
    const before = new Map<Role, number>();
    for (const role of ROLES) before.set(role, (await permissionsOf(role)).size);
    for (const role of ROLES) {
      for (const permission of [...permissionKeys, 'everything']) {
        await database().execute(sql`INSERT INTO withheld_permissions VALUES (${role}, ${permission}) ON CONFLICT DO NOTHING`);
      }
    }
    for (const role of ROLES) expect((await permissionsOf(role)).size).toBeLessThanOrEqual(before.get(role) ?? 0);
    const administrator = await addPerson('administrator');
    expect(() => requirePermission(administrator, 'access.manage')).not.toThrow();
    await database().execute(sql`DELETE FROM withheld_permissions`);
  });

  it('lets somebody in who has one of several permissions', async () => {
    const guide = await addPerson('tour_guide');
    expect(() => requireOneOf(guide, 'departures.manage', 'departures.guide')).not.toThrow();
    expect(() => requireOneOf(guide, 'departures.manage', 'catalog.manage')).toThrow(/does not include/);
  });

  it('is changed only by the administrator', async () => {
    const target = editable[0] ?? { role: 'manager', permission: 'accounts.manage' };
    for (const role of ROLES.filter((one) => one !== 'administrator')) {
      const actor = await addPerson(role);
      const { refusal, changed } = await outcomeOf(() => setPermission(actor, { ...target, allowed: 'no' }));
      expect(refusal, role).toMatch(/your role does not include/i);
      expect(changed, role).toEqual([]);
    }
  });

  it('can be taken away and given back, once each', async () => {
    const administrator = await addPerson('administrator');
    const tables = ['audit_entries', 'audit_tip', 'withheld_permissions'];
    for (const { role, permission } of editable) {
      const take = () => outcomeOf(() => setPermission(administrator, { role, permission, allowed: 'no' }));
      const give = () => outcomeOf(() => setPermission(administrator, { role, permission, allowed: 'yes' }));
      expect((await take()).changed).toEqual(tables);
      expect((await permissionsOf(role)).has(permission)).toBe(false);
      expect((await take()).changed).toEqual([]);
      expect((await give()).changed).toEqual(tables);
      expect((await permissionsOf(role)).has(permission)).toBe(true);
      expect((await give()).changed).toEqual([]);
    }
  });

  it('cannot be given to a role whose job it is not, or taken from the administrator', async () => {
    const administrator = await addPerson('administrator');
    for (const permission of permissionKeys) {
      for (const role of ROLES) {
        const belongs = (PERMISSIONS[permission].roles as readonly Role[]).includes(role);
        if (belongs && role !== 'administrator') continue;
        for (const allowed of ['yes', 'no']) await refusalOf(() => setPermission(administrator, { role, permission, allowed }));
      }
    }
    for (const wrong of [undefined, null, '', 'everything', ['manager'], {}, 1, '__proto__']) {
      await refusalOf(() => setPermission(administrator, { role: wrong, permission: 'accounts.manage', allowed: 'yes' }));
      await refusalOf(() => setPermission(administrator, { role: 'manager', permission: wrong, allowed: 'yes' }));
    }
  });
});
