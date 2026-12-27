import type { Metadata } from 'next';
import { listSettings } from '@/modules/settings';
import { Field, TextArea } from '@/ui/field';
import { Line, Lines, Panel } from '@/ui/panel';
import { Sheet } from '@/ui/sheet';
import { requirePageFor } from '../../_lib/session';
import { PageTitle, SignedInFrame } from '../../_parts/signed-in-frame';
import { changeSettingAction } from './actions';

export const metadata: Metadata = { title: 'Settings' };

export default async function SettingsPage() {
  const actor = await requirePageFor('settings.manage');
  const settings = await listSettings(actor);
  return (
    <SignedInFrame actor={actor}>
      <PageTitle intro="A change counts for new work. Bookings that already exist keep the dates and fees they were given.">Settings</PageTitle>
      <div className="max-w-3xl">
        <Panel>
          <Lines>
            {settings.map(({ key, label, value, lines }) => (
              <Line key={key} className="justify-between">
                <span className="min-w-0 flex-1 basis-64">
                  <span className="block text-[0.9375rem] text-soft">{label}</span>
                  <span className="block whitespace-pre-line font-semibold">{value}</span>
                </span>
                <Sheet key={value} open="Change" look="quiet" size="small" title={label} action={changeSettingAction} submit="Save">
                  <input type="hidden" name="key" value={key} />
                  {lines ? (
                    <TextArea name="value" label="New text" defaultValue={value} required maxLength={1000} />
                  ) : (
                    <Field name="value" label="New value" defaultValue={value} required maxLength={200} />
                  )}
                </Sheet>
              </Line>
            ))}
          </Lines>
        </Panel>
      </div>
    </SignedInFrame>
  );
}
