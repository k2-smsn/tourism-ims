import type { BookingView } from '@/modules/bookings';
import { documentWords } from '@/modules/catalog';
import type { OrderView } from '@/modules/orders';
import type { TravelerView } from '@/modules/travelers';
import { addDays, daysBetween, today, type Day } from '@/platform/clock';
import { showMoney } from '@/platform/money';
import { plural } from '@/platform/words';

// THE SIX CHECKS
// Each one says in words how it stands, who has to act, and until when. Nothing is saved, so the answer is never old.

export type CheckName = 'payment' | 'travelers' | 'documents' | 'reservations' | 'preparation' | 'people';

export interface Check {
  name: CheckName;
  done: boolean;
  text: string;
  // Nobody has to act on a check that is done.
  acts: 'customer' | 'staff' | null;
  dueOn: Day | null;
  late: boolean;
}

export type ReadinessState = 'ready' | 'needs_work' | 'at_risk';

export interface Readiness {
  state: ReadinessState;
  checks: Check[];
}

export interface TripFacts {
  booking: BookingView;
  travelers: TravelerView[];
  order: OrderView | null;
  hasGuide: boolean;
}

const DETAILS_BEFORE = 14;
const PEOPLE_BEFORE = 10;
const RISK_DAYS = 7;
export const PASSPORT_MONTHS = 6;

type Finding = Omit<Check, 'name' | 'late'>;
const done = (text: string): Finding => ({ done: true, text, acts: null, dueOn: null });
const open = (acts: 'customer' | 'staff', text: string, dueOn: Day | null): Finding => ({ done: false, text, acts, dueOn });

function checkPayment({ booking: { balance } }: TripFacts): Finding {
  if (balance.owed === 0) return done('Everything is paid');
  if (balance.waiting >= balance.owed) return open('staff', 'A payment is being checked', balance.dueOn);
  return open('customer', `${showMoney(balance.owed - balance.waiting)} is left to pay`, balance.dueOn);
}

function checkTravelers({ booking, travelers }: TripFacts): Finding {
  const missing = booking.people - travelers.length;
  if (missing <= 0) return done(`${plural(travelers.length, 'traveler')} listed`);
  return open('customer', `${plural(missing, 'traveler')} not listed yet`, addDays(booking.startsOn, -DETAILS_BEFORE));
}

export function monthsAfter(day: Day, months: number): Day {
  const [year = 0, month = 1, date = 1] = day.split('-').map(Number);
  // The last day of a short month is used when the same date does not exist there.
  const lastDate = new Date(Date.UTC(year, month - 1 + months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - 1 + months, Math.min(date, lastDate))).toISOString().slice(0, 10);
}

function checkDocuments({ booking, travelers }: TripFacts): Finding {
  const needed = booking.service.documents;
  if (needed.length === 0) return done('This trip needs no documents');
  const dueOn = addDays(booking.startsOn, -DETAILS_BEFORE);
  const validUntil = monthsAfter(booking.endsOn, PASSPORT_MONTHS);
  let waiting = 0;
  for (const traveler of travelers) {
    // The trip can start to need a passport after somebody was listed without one.
    if (needed.includes('passport') && traveler.passportExpiresOn === null) {
      return open('customer', `The passport number of ${traveler.name} is missing`, dueOn);
    }
    if (traveler.passportExpiresOn !== null && traveler.passportExpiresOn < validUntil) {
      return open('customer', `The passport of ${traveler.name} has to last ${PASSPORT_MONTHS} months after the trip`, dueOn);
    }
    for (const kind of needed) {
      const status = traveler.documents.find((document) => document.kind === kind)?.status;
      if (!status) return open('customer', `The ${documentWords[kind]} of ${traveler.name} is missing`, dueOn);
      if (status === 'rejected') return open('customer', `The ${documentWords[kind]} of ${traveler.name} has to be sent again`, dueOn);
      if (status === 'pending') waiting += 1;
    }
  }
  if (travelers.length < booking.people) return open('customer', 'Documents of everybody are needed', dueOn);
  return waiting > 0 ? open('staff', `${plural(waiting, 'document')} to check`, dueOn) : done('All documents are verified');
}

function checkTasks({ order }: TripFacts, kind: 'reservation' | 'preparation', finished: string): Finding {
  if (!order) return open('staff', 'Starts when the trip is confirmed', null);
  const [next, ...others] = order.tasks.filter((task) => task.kind === kind && task.status === 'to_do');
  if (!next) return done(finished);
  return open('staff', others.length === 0 ? next.title : `${next.title}, and ${others.length} more`, next.dueOn);
}

function checkPeople({ booking, order, hasGuide }: TripFacts): Finding {
  const dueOn = addDays(booking.startsOn, -PEOPLE_BEFORE);
  if (!order) return open('staff', 'Starts when the trip is confirmed', null);
  if (!order.person) return open('staff', 'Nobody is assigned yet', dueOn);
  if (booking.departureId && !hasGuide) return open('staff', 'The tour has no guide yet', dueOn);
  return done(`${order.person} takes care of it`);
}

export function judge(facts: TripFacts): Readiness {
  const findings: Record<CheckName, Finding> = {
    payment: checkPayment(facts),
    travelers: checkTravelers(facts),
    documents: checkDocuments(facts),
    reservations: checkTasks(facts, 'reservation', 'Everything is reserved'),
    preparation: checkTasks(facts, 'preparation', 'Everything is prepared'),
    people: checkPeople(facts),
  };
  const checks = (Object.entries(findings) as [CheckName, Finding][]).map(([name, finding]) => ({
    name,
    ...finding,
    late: !finding.done && finding.dueOn !== null && finding.dueOn < today(),
  }));
  if (checks.every((check) => check.done)) return { state: 'ready', checks };
  const soon = daysBetween(today(), facts.booking.startsOn) <= RISK_DAYS;
  return { state: soon || checks.some((check) => check.late) ? 'at_risk' : 'needs_work', checks };
}
