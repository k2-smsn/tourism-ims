import type { Role } from '@/modules/access';
import type { Person } from '@/modules/audit';
import type { Day } from '@/platform/clock';
import type { Change } from '@/platform/database';

// What can happen, and what is told about it.
export interface Events {
  'customer signed up': { accountId: number; name: string; email: string };
  // Told before it happens, so a module with open work for this person can refuse.
  'staff leaves role': { accountId: number; name: string; role: Role };
  'leave approved': { accountId: number; from: Day; to: Day };
  'departure cancelled': { departureId: number; reason: string };
  'departure completed': { departureId: number };
  'group informed': { departureId: number; author: string; text: string };
  // Money arrived, or the price is different.
  'invoice changed': { invoiceId: number };
  'booking confirmed': { bookingId: number };
  'booking moved': { bookingId: number; from: Day; to: Day };
  'booking cancelled': { bookingId: number; reason: string };
  'order completed': { orderId: number; bookingId: number };
}

type Listener<Name extends keyof Events> = (tx: Change, who: Person, event: Events[Name]) => Promise<void>;

// Who reacts to what, in this order. The module that announces something does not know who listens.
// A listener is loaded when it is needed, because it may use the module that announced.
const listeners: { [Name in keyof Events]: (() => Promise<Listener<Name>>)[] } = {
  'customer signed up': [async () => (await import('@/modules/customers')).onCustomerSignedUp],
  'staff leaves role': [
    async () => (await import('@/modules/departures')).onStaffLeavesRole,
    async () => (await import('@/modules/orders')).onStaffLeavesRole,
    async () => (await import('@/modules/appointments')).onStaffLeavesRole,
  ],
  'leave approved': [
    async () => (await import('@/modules/departures')).onLeaveApproved,
    async () => (await import('@/modules/appointments')).onLeaveApproved,
  ],
  'departure cancelled': [async () => (await import('@/modules/bookings')).onDepartureCancelled],
  'departure completed': [],
  'group informed': [],
  'invoice changed': [async () => (await import('@/modules/bookings')).onInvoiceChanged],
  'booking confirmed': [async () => (await import('@/modules/orders')).onBookingConfirmed],
  'booking moved': [async () => (await import('@/modules/orders')).onBookingMoved],
  'booking cancelled': [async () => (await import('@/modules/orders')).onBookingCancelled],
  'order completed': [async () => (await import('@/modules/bookings')).onOrderCompleted],
};

// Tells every listener inside the change that is being made. When one of them refuses, nothing is saved.
export async function announce<Name extends keyof Events>(tx: Change, who: Person, name: Name, event: Events[Name]): Promise<void> {
  for (const load of listeners[name]) {
    const listener = await load();
    await listener(tx, who, event);
  }
}
