import { Check, CircleDashed, Clock, X } from 'lucide-react';
import { classes } from './classes';

export type Tone = 'good' | 'waiting' | 'bad' | 'over';

const tones = {
  good: { look: 'bg-good-soft text-good', Icon: Check },
  waiting: { look: 'bg-accent/20 text-ink', Icon: Clock },
  bad: { look: 'bg-bad-soft text-bad', Icon: X },
  over: { look: 'bg-sunken text-soft', Icon: CircleDashed },
};

// A state in words. The sign beside it helps people who do not see the colour.
export function Status({ tone, children }: { tone: Tone; children: string }) {
  const { look, Icon } = tones[tone];
  return (
    <span className={classes('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-sm font-semibold', look)}>
      <Icon aria-hidden size={14} strokeWidth={2.5} />
      {children}
    </span>
  );
}
