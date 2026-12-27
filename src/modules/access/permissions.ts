import { and, eq } from 'drizzle-orm';
import { pgTable, primaryKey, text } from 'drizzle-orm/pg-core';
import { record, type Person } from '@/modules/audit';
import { change, database } from '@/platform/database';
import { readChoice } from '@/platform/input';
import { Refusal } from '@/platform/refusal';
import { roleNames, ROLES, type Role } from './roles';

// The jobs that each permission belongs to. No setting can give a permission to another role.
export const PERMISSIONS = {
  'accounts.manage': { label: 'Manage accounts', roles: ['administrator'] },
  'access.manage': { label: 'Change role permissions', roles: ['administrator'] },
  'settings.manage': { label: 'Change settings', roles: ['administrator'] },
  'audit.view': { label: 'View the audit trail', roles: ['administrator', 'manager'] },
  'customers.view': { label: 'View customers', roles: ['manager', 'travel_staff', 'accounting'] },
  'customers.manage': { label: 'Add and edit customers', roles: ['travel_staff'] },
  'employees.view': { label: 'View employees and their leave', roles: ['manager'] },
  'leave.request': { label: 'Ask for leave', roles: ['travel_staff', 'accounting', 'tour_guide'] },
  'leave.answer': { label: 'Answer leave requests', roles: ['manager'] },
  'catalog.view': { label: 'View services', roles: ['manager', 'travel_staff'] },
  'catalog.manage': { label: 'Add and edit services', roles: ['manager'] },
  'departures.view': { label: 'View departures', roles: ['manager', 'travel_staff'] },
  'departures.manage': { label: 'Plan departures and guides', roles: ['manager'] },
  'departures.guide': { label: 'Guide the departures assigned to them', roles: ['tour_guide'] },
  'bookings.view': { label: 'View bookings', roles: ['manager', 'travel_staff'] },
  'bookings.manage': { label: 'Book, move and cancel trips for customers', roles: ['travel_staff'] },
  'quotations.view': { label: 'View quotations', roles: ['manager', 'travel_staff'] },
  'quotations.manage': { label: 'Price trips on request', roles: ['travel_staff'] },
  'appointments.view': { label: 'View appointments', roles: ['manager', 'travel_staff'] },
  'appointments.manage': { label: 'Receive customers at the office', roles: ['travel_staff'] },
  'travelers.check': { label: 'Check travelers and their documents', roles: ['travel_staff'] },
  'announcements.send': { label: 'Send announcements', roles: ['manager'] },
  'orders.view': { label: 'View service orders', roles: ['manager', 'travel_staff'] },
  'orders.assign': { label: 'Assign service orders', roles: ['manager'] },
  'orders.work': { label: 'Work on the orders assigned to them', roles: ['travel_staff'] },
  'suppliers.view': { label: 'View suppliers', roles: ['manager', 'travel_staff'] },
  'suppliers.manage': { label: 'Add and edit suppliers', roles: ['travel_staff'] },
  'invoices.view': { label: 'View invoices', roles: ['manager', 'travel_staff', 'accounting'] },
  'invoices.manage': { label: 'Charge, discount and refund', roles: ['accounting'] },
  'reports.money': { label: 'View the money report', roles: ['manager', 'accounting'] },
  'reports.trips': { label: 'View the trip report', roles: ['manager'] },
  'payments.view': { label: 'View payment proofs', roles: ['manager', 'accounting'] },
  'payments.check': { label: 'Check payment proofs', roles: ['accounting'] },
  'payments.send': { label: 'Send payment proofs', roles: ['customer', 'travel_staff'] },
  'trips.own': { label: 'Book and manage their own trips', roles: ['customer'] },
  'profile.own': { label: 'Edit their own details', roles: ['customer'] },
} as const satisfies Record<string, { label: string; roles: readonly Role[] }>;

export type Permission = keyof typeof PERMISSIONS;
export const permissionKeys = Object.keys(PERMISSIONS) as Permission[];

// A signed-in person, with what they may do at this moment.
export interface Actor extends Person {
  accountId: number;
  role: Role;
  permissions: ReadonlySet<Permission>;
}

const withheld = pgTable(
  'withheld_permissions',
  { role: text().notNull(), permission: text().notNull() },
  (table) => [primaryKey({ columns: [table.role, table.permission] })],
);

function belongsTo(role: Role, permission: Permission): boolean {
  return (PERMISSIONS[permission].roles as readonly Role[]).includes(role);
}

// The administrator keeps every permission of the job, so nobody can lock the last one out.
export async function permissionsOf(role: Role): Promise<Set<Permission>> {
  const own = permissionKeys.filter((permission) => belongsTo(role, permission));
  if (role === 'administrator' || own.length === 0) return new Set(own);
  const rows = await database().select().from(withheld).where(eq(withheld.role, role));
  return new Set(own.filter((permission) => !rows.some((row) => row.permission === permission)));
}

export function requirePermission(actor: Actor, permission: Permission): void {
  if (!actor.permissions.has(permission)) throw new Refusal('Your role does not include this.');
}

// For work that one of several jobs may do. The function that asks then checks which record it is.
export function requireOneOf(actor: Actor, ...permissions: Permission[]): void {
  if (!permissions.some((permission) => actor.permissions.has(permission))) throw new Refusal('Your role does not include this.');
}

export interface PermissionRow {
  permission: Permission;
  label: string;
  roles: { role: Role; name: string; allowed: boolean; fixed: boolean }[];
}

export async function listPermissions(actor: Actor): Promise<PermissionRow[]> {
  requirePermission(actor, 'access.manage');
  const rows = await database().select().from(withheld);
  return permissionKeys.map((permission) => ({
    permission,
    label: PERMISSIONS[permission].label,
    roles: PERMISSIONS[permission].roles.map((role: Role) => ({
      role,
      name: roleNames[role],
      fixed: role === 'administrator',
      allowed: role === 'administrator' || !rows.some((row) => row.role === role && row.permission === permission),
    })),
  }));
}

export async function setPermission(
  actor: Actor,
  input: { role: unknown; permission: unknown; allowed: unknown },
): Promise<void> {
  requirePermission(actor, 'access.manage');
  const role = readChoice(input.role, ROLES, 'role', 'role');
  const permission = readChoice(input.permission, permissionKeys, 'permission', 'permission');
  const allowed = readChoice(input.allowed, ['yes', 'no'], 'allowed', 'answer') === 'yes';
  if (role === 'administrator') throw new Refusal('The administrator always keeps these permissions.');
  if (!belongsTo(role, permission)) {
    throw new Refusal(`“${PERMISSIONS[permission].label}” is not part of the work of this role.`);
  }

  await change(async (tx) => {
    const changed = allowed
      ? await tx
          .delete(withheld)
          .where(and(eq(withheld.role, role), eq(withheld.permission, permission)))
          .returning()
      : await tx.insert(withheld).values({ role, permission }).onConflictDoNothing().returning();
    if (changed.length === 0) return;
    record(tx, actor, {
      action: allowed ? 'Give permission' : 'Take permission',
      subject: 'Role permissions',
      summary: `${roleNames[role]}: ${PERMISSIONS[permission].label}`,
      before: { allowed: !allowed },
      after: { allowed },
    });
  });
}
