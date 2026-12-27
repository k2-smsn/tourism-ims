import { PERIODS, type Period } from '@/modules/reports';
import { valueOf, type Query } from '../_lib/query';
import { Choices } from './filters';

const periodNames: Record<Period, string> = {
  this_month: 'This month',
  last_month: 'Last month',
  half_year: 'Six months',
  this_year: 'This year',
  last_year: 'Last year',
};
const FIRST: Period = 'half_year';

// The period in the address. Anything unknown shows the usual one.
export const periodIn = (query: Query): Period => PERIODS.find((period) => period === valueOf(query, 'period')) ?? FIRST;

export function PeriodChoices({ path, query }: { path: string; query: Query }) {
  return (
    <Choices path={path} query={{ period: periodIn(query) }} name="period" label="Period" options={PERIODS.map((value) => ({ value, label: periodNames[value] }))} />
  );
}
