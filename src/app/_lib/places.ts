import type { Actor, Permission } from '@/modules/access';

export interface Place {
  href: string;
  label: string;
  needs: Permission;
}

// The menu of the staff side, in groups. A place is shown only to people who can open it.
export const staffPlaces: { title: string; places: Place[] }[] = [
  {
    title: 'People',
    places: [{ href: '/staff/customers', label: 'Customers', needs: 'customers.view' }],
  },
  {
    title: 'System',
    places: [
      { href: '/staff/accounts', label: 'Accounts', needs: 'accounts.manage' },
      { href: '/staff/permissions', label: 'Role permissions', needs: 'access.manage' },
      { href: '/staff/settings', label: 'Settings', needs: 'settings.manage' },
      { href: '/staff/audit', label: 'Audit trail', needs: 'audit.view' },
    ],
  },
];

export function placesFor(actor: Actor) {
  return staffPlaces
    .map(({ title, places }) => ({ title, places: places.filter(({ needs }) => actor.permissions.has(needs)) }))
    .filter(({ places }) => places.length > 0);
}

// Where somebody starts after signing in.
export function homeOf(actor: Actor): string {
  return placesFor(actor)[0]?.places[0]?.href ?? '/account';
}
