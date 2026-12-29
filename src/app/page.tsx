import { Check, Circle, TriangleAlert } from 'lucide-react';
import { ButtonLink } from '@/ui/button';
import { Ring, type RingPart } from '@/ui/ring';
import { Scene } from '@/ui/scene';
import { PublicFrame } from './_parts/public-frame';

const example: { label: string; detail: string; state: RingPart }[] = [
  { label: 'Payment', detail: 'Fully paid', state: 'done' },
  { label: 'Travelers', detail: 'Three people listed', state: 'done' },
  { label: 'Papers', detail: 'Marco’s ID is too blurred to read', state: 'late' },
  { label: 'Reservations', detail: 'Rooms and boat confirmed', state: 'done' },
  { label: 'Preparation', detail: 'Trip briefing on Monday', state: 'open' },
  { label: 'Your people', detail: 'Jun plans it, Tala guides you', state: 'done' },
];
const signs = { done: Check, open: Circle, late: TriangleAlert };
const looks = { done: 'bg-accent text-on-accent', open: 'bg-sunken text-soft', late: 'bg-bad-soft text-bad' };

const steps = [
  { title: 'Pick a trip', text: 'Choose a date with open seats, or tell us what you have in mind and get a price.' },
  { title: 'Hold your seats', text: 'Send the down payment. A person checks it, and your trip is confirmed.' },
  { title: 'Watch it come together', text: 'Every room, ticket and paper shows up as it is settled, with what is still missing.' },
  { title: 'Leave when the ring closes', text: 'Your guide has the list, your papers are checked, and nothing is owed.' },
];

export default function FrontPage() {
  return (
    <PublicFrame>
      <section className="mx-auto max-w-6xl px-5 pb-20 pt-10 lg:pt-14">
        <div className="grid items-end gap-x-12 gap-y-6 lg:grid-cols-[1.6fr_1fr]">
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
        </div>

        <div className="relative mt-10 lg:mt-12">
          <Scene
            name="beach"
            sizes="(min-width: 1152px) 1112px, 94vw"
            alt="Guyam Island near Siargao from above, with outrigger boats in clear water around a white beach"
            first
            className="aspect-[4/3] w-full rounded-[2rem] sm:aspect-[2/1] lg:aspect-auto lg:h-[39rem]"
          />
          <figure className="relative mx-3 -mt-14 rounded-[2rem] bg-surface p-6 shadow-xl shadow-black/15 sm:mx-10 sm:p-8 lg:absolute lg:right-8 lg:top-1/2 lg:mx-0 lg:mt-0 lg:w-[25rem] lg:-translate-y-1/2 lg:p-7">
            <div className="flex items-center gap-6">
              <Ring parts={example.map(({ state }) => state)} label="Four of six checks are done, and one is late" />
              <div>
                <p className="text-soft">Leaves in 9 days</p>
                <h2 className="text-2xl">Four days in Siargao</h2>
              </div>
            </div>
            <ul className="mt-6 divide-y divide-line lg:mt-4">
              {example.map(({ label, detail, state }) => {
                const Sign = signs[state];
                return (
                  <li key={label} className="flex items-center gap-4 py-3 lg:py-2">
                    <span className={`grid size-7 shrink-0 place-items-center rounded-full ${looks[state]}`}>
                      <Sign aria-hidden size={15} strokeWidth={2.75} />
                    </span>
                    <span className="min-w-0">
                      <span className="block font-semibold">{label}</span>
                      <span className="block text-[0.9375rem] text-soft">{detail}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
            <figcaption className="sr-only">A trip that still needs a clearer photo of one ID.</figcaption>
          </figure>
        </div>
      </section>

      <section id="how" className="mx-auto max-w-6xl px-5 py-16">
        <h2 className="max-w-2xl text-4xl sm:text-5xl">From an idea to the airport, one step at a time.</h2>
        <ol className="mt-12 grid gap-x-10 gap-y-10 sm:grid-cols-2">
          {steps.map(({ title, text }, index) => (
            <li key={title} className="flex gap-5">
              <span aria-hidden className="text-3xl font-bold text-accent-strong">
                {index + 1}
              </span>
              <div>
                <h3 className="text-xl">{title}</h3>
                <p className="mt-2 text-soft">{text}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>
    </PublicFrame>
  );
}
