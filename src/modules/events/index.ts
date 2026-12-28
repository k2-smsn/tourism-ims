import type { Role } from '@/modules/access';
import type { Person } from '@/modules/audit';
import type { DocumentKind } from '@/modules/catalog';
import type { tellAbout } from '@/modules/notifications';
import type { Day } from '@/platform/clock';
import type { Change } from '@/platform/database';

// What can happen, and what is told about it.
export interface Events {
  'customer signed up': { accountId: number; name: string; email: string };
  // Told before it happens, so a module with open work for this person can refuse.
  'staff leaves role': { accountId: number; name: string; role: Role };
  // Told before it is saved, so a module with work on these days can refuse.
  'leave approved': { accountId: number; from: Day; to: Day };
  'leave answered': { accountId: number; from: Day; to: Day; approved: boolean; answer: string | null };
  // Something that visitors see is different, such as a price, a date or the seats that are left.
  'offer changed': Record<string, never>;
  'departure cancelled': { departureId: number; reason: string };
  'guide assigned': { departureId: number; accountId: number };
  'departure completed': { departureId: number };
  'group informed': { departureId: number; author: string; text: string };
  // Money arrived, or the price is different.
  'invoice changed': { invoiceId: number };
  'price changed': { invoiceId: number; label: string; amount: number };
  // The reason is null when the payment arrived.
  'payment checked': { invoiceId: number; amount: number; reason: string | null };
  'refund released': { invoiceId: number; amount: number; reference: string };
  'booking confirmed': { bookingId: number };
  'booking moved': { bookingId: number; from: Day; to: Day };
  'booking cancelled': { bookingId: number; reason: string };
  'request declined': { bookingId: number; kind: 'move' | 'cancel'; answer: string };
  'document rejected': { bookingId: number; traveler: string; kind: DocumentKind };
  // The amount is null when there is no price for this trip.
  'quotation answered': { quotationId: number; customerId: number; serviceId: number; amount: number | null; reason: string | null };
  // The member of staff is the one who had the visit before the change.
  'appointment changed': {
    customerId: number;
    staffId: number | null;
    day: Day;
    hour: number;
    change: 'confirmed' | 'taken over' | 'moved' | 'cancelled';
    reason: string | null;
  };
  'order assigned': { orderId: number; bookingId: number; accountId: number };
  'order completed': { orderId: number; bookingId: number };
}

type Listener<Name extends keyof Events> = (tx: Change, who: Person, event: Events[Name]) => Promise<void>;

// The messages about an event are written after the other modules have done their part.
const messages = <Name extends Parameters<typeof tellAbout>[0]>(name: Name) => async () =>
  (await import('@/modules/notifications')).tellAbout(name);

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
  'leave answered': [messages('leave answered')],
  'offer changed': [async () => (await import('@/modules/showcase')).onOfferChanged],
  'departure cancelled': [async () => (await import('@/modules/bookings')).onDepartureCancelled, messages('departure cancelled')],
  'guide assigned': [messages('guide assigned')],
  'departure completed': [],
  'group informed': [messages('group informed')],
  'invoice changed': [async () => (await import('@/modules/bookings')).onInvoiceChanged],
  'price changed': [messages('price changed')],
  'payment checked': [messages('payment checked')],
  'refund released': [messages('refund released')],
  'booking confirmed': [async () => (await import('@/modules/orders')).onBookingConfirmed, messages('booking confirmed')],
  'booking moved': [async () => (await import('@/modules/orders')).onBookingMoved, messages('booking moved')],
  'booking cancelled': [async () => (await import('@/modules/orders')).onBookingCancelled, messages('booking cancelled')],
  'request declined': [messages('request declined')],
  'document rejected': [messages('document rejected')],
  'quotation answered': [messages('quotation answered')],
  'appointment changed': [messages('appointment changed')],
  'order assigned': [messages('order assigned')],
  'order completed': [async () => (await import('@/modules/bookings')).onOrderCompleted],
};

// Tells every listener inside the change that is being made. When one of them refuses, nothing is saved.
export async function announce<Name extends keyof Events>(tx: Change, who: Person, name: Name, event: Events[Name]): Promise<void> {
  for (const load of listeners[name]) {
    const listener = await load();
    await listener(tx, who, event);
  }
}
