import { askForAppointment, confirmAppointment, listAppointments } from '@/modules/appointments';
import { addDays, today, type Day } from '@/platform/clock';
import type { ExamplePerson, People } from './people';

// The office is closed on Sundays, so the day after is taken instead.
const officeDay = (inDays: number): Day => {
  const day = addDays(today(), inDays);
  return new Date(day).getUTCDay() === 0 ? addDays(day, 1) : day;
};

export async function addAppointments(people: People): Promise<void> {
  const { lia, theo, ines, planner } = people as Record<string, ExamplePerson>;
  if (!lia || !theo || !ines || !planner) throw new Error('An example person is missing.');
  await askForAppointment(lia, { day: officeDay(3), hour: '10', topic: 'The last questions before we fly to Siargao.' });
  await askForAppointment(theo, { day: officeDay(5), hour: '14', topic: 'Which visa papers do we need for Hong Kong?' });
  await askForAppointment(ines, { day: officeDay(8), hour: '11', topic: 'Moving our trip to the later week.' });
  const { appointments } = await listAppointments(planner, {});
  await confirmAppointment(planner, { appointmentId: appointments.find((visit) => visit.customer.name === lia.name)?.id });
}
