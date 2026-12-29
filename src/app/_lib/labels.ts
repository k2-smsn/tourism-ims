import type { AppointmentStatus } from '@/modules/appointments';
import type { BookingStatus, ChangeRequest } from '@/modules/bookings';
import type { DocumentKind, Scene, ServiceKind, TaskKind } from '@/modules/catalog';
import type { DepartureStatus } from '@/modules/departures';
import type { Leave } from '@/modules/employees';
import type { OrderState, Task } from '@/modules/orders';
import type { ProofStatus } from '@/modules/payment-proofs';
import type { CheckName, ReadinessState } from '@/modules/readiness';
import type { QuotationState } from '@/modules/quotations';
import type { SupplierKind } from '@/modules/suppliers';
import type { Tone } from '@/ui/status';

// How states and kinds are written for people, in one place, so a word means the same on every page.

export const kindNames: Record<ServiceKind, string> = {
  scheduled: 'Tour on fixed days',
  any_date: 'Any day you like',
  on_request: 'Priced on request',
};
export const sceneNames: Record<Scene, string> = { beach: 'Beach', sea: 'Open sea', mountain: 'Mountains', city: 'City', temples: 'Temples' };
export const documentNames: Record<DocumentKind, string> = { id: 'Valid ID', passport: 'Passport', visa: 'Visa' };
export const taskNames: Record<TaskKind, string> = { reservation: 'Reservation', preparation: 'Preparation' };

type Label = { tone: Tone; label: string };
export const departureStates: Record<DepartureStatus, Label> = {
  open: { tone: 'good', label: 'Open for booking' },
  closed: { tone: 'waiting', label: 'Booking closed' },
  completed: { tone: 'over', label: 'Completed' },
  cancelled: { tone: 'bad', label: 'Cancelled' },
};
export const leaveStates: Record<Leave['status'], Label> = {
  pending: { tone: 'waiting', label: 'Waiting for an answer' },
  approved: { tone: 'good', label: 'Approved' },
  rejected: { tone: 'bad', label: 'Not approved' },
  cancelled: { tone: 'over', label: 'Cancelled' },
};

export const appointmentStates: Record<AppointmentStatus, Label> = {
  pending: { tone: 'waiting', label: 'To be confirmed' },
  confirmed: { tone: 'good', label: 'Confirmed' },
  completed: { tone: 'over', label: 'Completed' },
  cancelled: { tone: 'bad', label: 'Cancelled' },
};
export const bookingStates: Record<BookingStatus, Label> = {
  pending: { tone: 'waiting', label: 'Waiting for payment' },
  confirmed: { tone: 'good', label: 'Confirmed' },
  completed: { tone: 'over', label: 'Completed' },
  cancelled: { tone: 'bad', label: 'Cancelled' },
};
export const requestStates: Record<ChangeRequest['status'], Label> = {
  pending: { tone: 'waiting', label: 'Waiting for an answer' },
  approved: { tone: 'good', label: 'Done' },
  rejected: { tone: 'bad', label: 'Not possible' },
};
export const readinessStates: Record<ReadinessState, Label> = {
  ready: { tone: 'good', label: 'Ready' },
  needs_work: { tone: 'waiting', label: 'Needs work' },
  at_risk: { tone: 'bad', label: 'At risk' },
};
export const checkNames: Record<CheckName, string> = {
  payment: 'Payment',
  travelers: 'Traveler details',
  documents: 'Travel documents',
  reservations: 'Reservations',
  preparation: 'Preparation',
  people: 'Assigned staff',
};
export const orderStates: Record<OrderState, Label> = {
  unassigned: { tone: 'waiting', label: 'Unassigned' },
  assigned: { tone: 'waiting', label: 'Assigned' },
  in_progress: { tone: 'waiting', label: 'In progress' },
  on_hold: { tone: 'over', label: 'On hold' },
  completed: { tone: 'good', label: 'Completed' },
  cancelled: { tone: 'bad', label: 'Cancelled' },
};
export const taskStates: Record<Task['status'], Label> = {
  to_do: { tone: 'waiting', label: 'To do' },
  done: { tone: 'good', label: 'Done' },
  skipped: { tone: 'over', label: 'Skipped' },
};
export const supplierNames: Record<SupplierKind, string> = {
  transport: 'Transport',
  rooms: 'Rooms',
  activity: 'Boats and activities',
  food: 'Food',
  other: 'Something else',
};
export const quotationStates: Record<QuotationState, Label> = {
  requested: { tone: 'waiting', label: 'Waiting for a price' },
  sent: { tone: 'good', label: 'Price sent' },
  expired: { tone: 'over', label: 'Price expired' },
  accepted: { tone: 'good', label: 'Accepted' },
  declined: { tone: 'bad', label: 'Declined' },
};
export const proofStates: Record<ProofStatus, Label> = {
  pending: { tone: 'waiting', label: 'Being checked' },
  verified: { tone: 'good', label: 'Verified' },
  rejected: { tone: 'bad', label: 'Rejected' },
};

export const optionsOf = <Value extends string>(names: Record<Value, string>) =>
  (Object.entries(names) as [Value, string][]).map(([value, label]) => ({ value, label }));
