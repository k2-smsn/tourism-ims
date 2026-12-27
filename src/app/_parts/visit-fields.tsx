import { FARTHEST_DAY, OFFICE_HOURS } from '@/modules/appointments';
import { addDays, today } from '@/platform/clock';
import { showHour } from '@/platform/words';
import { Field, SelectField } from '@/ui/field';

export function VisitFields({ day, hour }: { day?: string; hour?: number }) {
  return (
    <>
      <Field name="day" label="Day" type="date" min={addDays(today(), 1)} max={addDays(today(), FARTHEST_DAY)} hint="Monday to Saturday." defaultValue={day} required />
      <SelectField
        name="hour"
        label="Hour"
        hint="A visit takes up to 60 minutes."
        choose="Choose one"
        options={OFFICE_HOURS.map((start) => ({ value: String(start), label: showHour(start) }))}
        defaultValue={hour === undefined ? '' : String(hour)}
        required
      />
    </>
  );
}
