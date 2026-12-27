import type { Check, Readiness } from '@/modules/readiness';
import { plural, showDate } from '@/platform/words';
import { Line, Lines, Panel } from '@/ui/panel';
import { Ring, type RingPart } from '@/ui/ring';
import { Status } from '@/ui/status';
import { checkNames, readinessStates } from '../_lib/labels';

const partOf = ({ done, late }: Check): RingPart => (done ? 'done' : late ? 'late' : 'open');

export function ReadinessRing({ readiness, size }: { readiness: Readiness; size?: 'small' | 'normal' | 'large' }) {
  const done = readiness.checks.filter((check) => check.done).length;
  return <Ring parts={readiness.checks.map(partOf)} size={size} label={`${done} of ${readiness.checks.length} checks are done`} />;
}

// The answer to "can this trip leave?". What the reader has to do comes first.
export function ReadinessPanel({ readiness, reader }: { readiness: Readiness; reader: 'customer' | 'staff' }) {
  const { state, checks } = readiness;
  const mine = checks.filter((check) => check.acts === reader);
  const others = checks.filter((check) => check.acts !== null && check.acts !== reader);
  const sentence =
    state === 'ready'
      ? 'Everything is done. This trip can leave.'
      : mine.length > 0
        ? reader === 'customer'
          ? `${mine.length === 1 ? 'One thing needs' : `${mine.length} things need`} you.`
          : `${plural(mine.length, 'thing')} left for the office.`
        : reader === 'customer'
          ? 'Nothing for you to do now. The office takes care of the rest.'
          : 'The customer has to act.';
  return (
    <Panel>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-4 p-5 sm:p-6">
        <ReadinessRing readiness={readiness} />
        <div className="min-w-0 flex-1 basis-48">
          <Status tone={readinessStates[state].tone}>{readinessStates[state].label}</Status>
          <p className="mt-2 text-xl font-semibold tracking-tight">{sentence}</p>
        </div>
      </div>
      <div className="border-t border-line">
        <Lines>
          {[...mine, ...others, ...checks.filter((check) => check.done)].map((check) => (
            <CheckLine key={check.name} check={check} reader={reader} />
          ))}
        </Lines>
      </div>
    </Panel>
  );
}

function CheckLine({ check, reader }: { check: Check; reader: 'customer' | 'staff' }) {
  const { name, done, text, acts, dueOn, late } = check;
  const who = acts === 'staff' ? 'Office' : reader === 'customer' ? 'You' : 'Customer';
  return (
    <Line className="justify-between">
      <span className="min-w-0 flex-1 basis-52">
        <span className="block font-semibold">{checkNames[name]}</span>
        <span className="block text-[0.9375rem] text-soft">
          {text}
          {!done && dueOn && `, by ${showDate(dueOn)}`}
        </span>
      </span>
      {done ? <Status tone="good">Done</Status> : <Status tone={late ? 'bad' : acts === reader ? 'waiting' : 'over'}>{late ? `${who}, late` : who}</Status>}
    </Line>
  );
}
