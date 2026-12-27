import type { DocumentKind, Scene, ServiceKind, TaskKind } from '@/modules/catalog';
import type { DepartureStatus } from '@/modules/departures';
import type { Leave } from '@/modules/employees';
import type { Tone } from '@/ui/status';

// How states and kinds are written for people, in one place, so a word means the same on every page.

export const kindNames: Record<ServiceKind, string> = {
  scheduled: 'Tour on fixed days',
  any_date: 'Any day you like',
  on_request: 'Priced on request',
};
export const sceneNames: Record<Scene, string> = { beach: 'Beach', sea: 'Open sea', mountain: 'Mountains', city: 'City' };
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

export const optionsOf = <Value extends string>(names: Record<Value, string>) =>
  (Object.entries(names) as [Value, string][]).map(([value, label]) => ({ value, label }));
