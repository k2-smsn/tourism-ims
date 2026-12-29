import { Check, Circle } from 'lucide-react';
import { ButtonLink } from '@/ui/button';
import { Ring } from '@/ui/ring';
import { Scene } from '@/ui/scene';
import { PublicFrame } from './_parts/public-frame';

const example: { label: string; detail: string; state: 'done' | 'open' }[] = [
  { label: 'Payment', detail: 'Fully paid', state: 'done' },
  { label: 'Travelers', detail: 'Three people listed', state: 'done' },
  { label: 'Papers', detail: 'Marco’s ID is still missing', state: 'open' },
  { label: 'Reservations', detail: 'Rooms and boat confirmed', state: 'done' },
  { label: 'Preparation', detail: 'Trip briefing on Monday', state: 'open' },
  { label: 'Your people', detail: 'Jun plans it, Tala guides you', state: 'done' },
];
const signs = { done: Check, open: Circle };
const looks = { done: 'bg-accent text-on-accent', open: 'bg-track text-ink' };

const steps = [
  { title: 'Pick a trip', text: 'Choose a date with open seats, or tell us what you have in mind and get a price.' },
  { title: 'Hold your seats', text: 'Send the down payment. A person checks it, and your trip is confirmed.' },
  { title: 'Watch it come together', text: 'Every room, ticket and paper shows up as it is settled, with what is still missing.' },
  { title: 'Leave when the ring closes', text: 'Your guide has the list, your papers are checked, and nothing is owed.' },
];

export default function FrontPage() {
  return (
    <PublicFrame>
      <section className="mx-auto grid max-w-6xl items-end gap-x-12 gap-y-6 px-5 pt-10 lg:grid-cols-[1.6fr_1fr] lg:pt-14">
        <h1 className="text-5xl sm:text-6xl lg:text-7xl">Travel with everything settled.</h1>
        <div>
          <p className="max-w-xl text-xl text-soft">
            Islaya keeps the payments, papers, rooms and people of your trip in one ring. When it closes, you are ready to go.
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <ButtonLink href="/trips">See the trips</ButtonLink>
            <ButtonLink href="#how" look="quiet">
              See how it works
            </ButtonLink>
          </div>
        </div>
      </section>

      <div className="mx-auto mt-10 max-w-[90rem] px-5 lg:mt-12">
        <Scene
          name="beach"
          sizes="(min-width: 1440px) 1400px, 94vw"
          alt="Guyam Island near Siargao from above, with outrigger boats in clear water around a white beach"
          first
          className="aspect-[4/3] w-full rounded-panel sm:aspect-[2/1] sm:rounded-[2rem] lg:aspect-[9/4]"
        />
      </div>

      <section className="mx-auto grid max-w-6xl items-center gap-x-12 gap-y-10 px-5 py-20 md:grid-cols-[auto_1fr] lg:gap-x-20 lg:py-32">
        <Ring size="huge" parts={example.map(({ state }) => state)} label="Four of six checks are done" />
        <div>
          <h2 className="text-4xl sm:text-5xl">See what is left before you leave.</h2>
          <p className="mt-5 max-w-xl text-xl text-soft">
            Every trip has six checks. Each one closes a part of the ring, and whatever is missing says what it needs.
          </p>
          <ul className="mt-10 grid gap-x-10 gap-y-6 sm:grid-cols-2">
            {example.map(({ label, detail, state }) => {
              const Sign = signs[state];
              return (
                <li key={label} className="flex gap-4">
                  <span className={`mt-0.5 grid size-7 shrink-0 place-items-center rounded-full ${looks[state]}`}>
                    <Sign aria-hidden size={15} strokeWidth={2.75} />
                  </span>
                  <span className="min-w-0">
                    <span className="block font-semibold">{label}</span>
                    <span className="block text-soft">{detail}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      <section id="how" className="mx-auto grid max-w-6xl items-center gap-x-20 gap-y-12 px-5 lg:grid-cols-2">
        <div>
          <h2 className="text-4xl sm:text-5xl">From an idea to the airport, one step at a time.</h2>
          <ol className="mt-10 grid gap-8">
            {steps.map(({ title, text }, index) => (
              <li key={title} className="flex gap-5">
                <span aria-hidden className="w-6 shrink-0 text-3xl font-bold leading-7 text-accent-strong">
                  {index + 1}
                </span>
                <div>
                  <h3 className="text-xl">{title}</h3>
                  <p className="mt-1.5 text-soft">{text}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
        <Scene name="temples" sizes="(min-width: 1024px) 1040px, 94vw" className="aspect-[4/3] w-full rounded-panel sm:aspect-[2/1] sm:rounded-[2rem] lg:aspect-[4/5]" />
      </section>
    </PublicFrame>
  );
}
