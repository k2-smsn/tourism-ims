import { theSystem } from '@/modules/audit';
import { comingReadiness, type Check } from '@/modules/readiness';
import { clock, daysBetween, today, type Day } from '@/platform/clock';
import { change } from '@/platform/database';
import { showDate } from '@/platform/words';
import { tellCustomer } from './sending';

const ONE_DAY = 24 * 60 * 60 * 1000;

// Each moment gives one reminder: a week before, the day before, and once when it is late.
function stageOf(dueOn: Day): string | null {
  const days = daysBetween(today(), dueOn);
  if (days < 0) return 'late';
  return days <= 1 ? 'tomorrow' : days <= 7 ? 'week' : null;
}

const checkWords: Partial<Record<Check['name'], string>> = { payment: 'Payment', travelers: 'Traveler details', documents: 'Travel documents' };

// Reminds customers of what they still have to do. It can run as often as wanted, because every reminder has its own
// occasion and is saved once.
export async function remindCustomers(): Promise<number> {
  let reminded = 0;
  for (const { booking, readiness } of await comingReadiness()) {
    // Somebody who just booked knows it already, and a trip that has begun is too late for a reminder.
    if (booking.startsOn <= today() || clock.now().getTime() - booking.createdAt.getTime() < ONE_DAY) continue;
    const open = readiness.checks.filter((check) => check.acts === 'customer' && check.dueOn !== null);
    for (const dueOn of new Set(open.map((check) => check.dueOn))) {
      const stage = dueOn && stageOf(dueOn);
      if (!dueOn || !stage) continue;
      const lines = open.filter((check) => check.dueOn === dueOn).map((check) => `${checkWords[check.name]}: ${check.text}.`);
      const occasion = `booking ${booking.id}, due ${dueOn}, ${stage}`;
      reminded += await change((tx) =>
        tellCustomer(
          tx,
          theSystem,
          booking.customer,
          {
            title: `${stage === 'late' ? 'This is late' : 'Still to do'}: ${booking.service.name}`,
            text: `${stage === 'late' ? 'It was needed by' : 'Please do this by'} ${showDate(dueOn)}.\n\n${lines.join('\n')}`,
            path: `/my-trips/${booking.id}`,
            occasion,
          },
          booking.id,
        ),
      );
    }
  }
  return reminded;
}
