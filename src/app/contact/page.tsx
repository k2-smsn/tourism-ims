import type { Metadata } from 'next';
import { connection } from 'next/server';
import { readShowcase } from '@/modules/showcase';
import { Facts, Panel } from '@/ui/panel';
import { PublicFrame } from '../_parts/public-frame';

export const metadata: Metadata = { title: 'Contact' };

export default async function ContactPage() {
  await connection();
  const { officeAddress, officePhone, officeEmail, officeHours } = (await readShowcase()).office;
  return (
    <PublicFrame>
      <div className="mx-auto max-w-xl px-5 py-14">
        <h1 className="text-5xl">Talk to us</h1>
        <p className="mb-8 mt-4 text-lg text-soft">A person answers, during office hours.</p>
        <Panel>
          <Facts
            facts={[
              { label: 'Phone', value: officePhone },
              { label: 'Email', value: officeEmail },
              { label: 'Office', value: officeAddress },
              { label: 'Hours', value: officeHours },
            ]}
          />
        </Panel>
      </div>
    </PublicFrame>
  );
}
