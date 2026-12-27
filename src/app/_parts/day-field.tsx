import type { Service } from '@/modules/catalog';
import { bookableDepartures } from '@/modules/departures';
import { addDays, today } from '@/platform/clock';
import { plural, showDates } from '@/platform/words';
import { Field, SelectField } from '@/ui/field';

// The day of a trip: a departure with free seats for a scheduled tour, or any day for everything else.
export async function DayField({ service, except }: { service: Service; except?: number | null }) {
  if (service.kind !== 'scheduled') {
    return <Field name="startsOn" label="First day" type="date" min={addDays(today(), 1)} max={addDays(today(), 730)} required />;
  }
  const departures = (await bookableDepartures(service.id)).filter(({ id, seats, seatsTaken }) => id !== except && seatsTaken < seats);
  const options = departures.map(({ id, startsOn, endsOn, seats, seatsTaken }) => ({
    value: String(id),
    label: `${showDates(startsOn, endsOn)}, ${plural(seats - seatsTaken, 'seat')} left`,
  }));
  return <SelectField name="departureId" label="Departure" options={options} choose={options.length > 0 ? 'Choose the days' : 'No other departure has seats'} required />;
}
