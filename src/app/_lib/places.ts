import type { Actor, Permission } from '@/modules/access';
import type { Waiting } from '@/modules/notifications';

export interface Place {
  href: string;
  label: string;
  needs: Permission;
  // The work whose number is shown beside the name.
  waits?: keyof Waiting;
}

// The menu of everybody who is signed in, in groups. A place is shown only to people who can open it.
export const allPlaces: { title: string; places: Place[] }[] = [
  {
    title: 'Trips',
    places: [
      { href: '/my-trips', label: 'My trips', needs: 'trips.own' },
      { href: '/appointments', label: 'Office visits', needs: 'trips.own' },
      { href: '/staff/trips', label: 'Coming trips', needs: 'bookings.view' },
      { href: '/staff/bookings', label: 'Bookings', needs: 'bookings.view', waits: 'requests' },
      { href: '/staff/orders', label: 'Service orders', needs: 'orders.view', waits: 'orders' },
      { href: '/staff/guide', label: 'My departures', needs: 'departures.guide' },
      { href: '/staff/quotations', label: 'Quotations', needs: 'quotations.view', waits: 'quotations' },
      { href: '/staff/departures', label: 'Departures', needs: 'departures.view' },
      { href: '/staff/services', label: 'Services', needs: 'catalog.view' },
      { href: '/staff/trip-report', label: 'Trip report', needs: 'reports.trips' },
    ],
  },
  {
    title: 'Money',
    places: [
      { href: '/staff/payments', label: 'Payments', needs: 'payments.view', waits: 'payments' },
      { href: '/staff/invoices', label: 'Invoices', needs: 'invoices.view', waits: 'refunds' },
      { href: '/staff/money-report', label: 'Money report', needs: 'reports.money' },
    ],
  },
  {
    title: 'People',
    places: [
      { href: '/staff/customers', label: 'Customers', needs: 'customers.view' },
      { href: '/staff/appointments', label: 'Appointments', needs: 'appointments.view', waits: 'appointments' },
      { href: '/staff/suppliers', label: 'Suppliers', needs: 'suppliers.view' },
      { href: '/staff/employees', label: 'Employees', needs: 'employees.view', waits: 'leave' },
      { href: '/staff/leave', label: 'My leave', needs: 'leave.request' },
    ],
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
  return allPlaces
    .map(({ title, places }) => ({ title, places: places.filter(({ needs }) => actor.permissions.has(needs)) }))
    .filter(({ places }) => places.length > 0);
}

// Where somebody starts after signing in.
export function homeOf(actor: Actor): string {
  return placesFor(actor)[0]?.places[0]?.href ?? '/account';
}
