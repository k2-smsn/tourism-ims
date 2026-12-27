import type { Metadata } from 'next';
import { roleNames } from '@/modules/access';
import { readOwnProfile } from '@/modules/customers';
import { readOwnAccount } from '@/modules/identity';
import { Field, PasswordField } from '@/ui/field';
import { Form, SubmitButton } from '@/ui/form';
import { Facts, Panel, PanelBody } from '@/ui/panel';
import { Sheet } from '@/ui/sheet';
import { requireActor } from '../_lib/session';
import { PageTitle, SignedInFrame } from '../_parts/signed-in-frame';
import { changePasswordAction, editOwnProfileAction } from './actions';

export const metadata: Metadata = { title: 'Your account' };

export default async function AccountPage() {
  const actor = await requireActor();
  const { name, email } = await readOwnAccount(actor);
  const profile = actor.permissions.has('profile.own') ? await readOwnProfile(actor) : null;
  return (
    <SignedInFrame actor={actor}>
      <PageTitle>Your account</PageTitle>
      <div className="grid max-w-xl gap-10">
        <Panel
          title="Details"
          note={profile && 'Your name is printed on tickets. Ask the office if it has to be corrected.'}
          action={
            profile && (
              <Sheet open="Edit" look="quiet" size="small" title="Edit your details" action={editOwnProfileAction} submit="Save">
                <Field name="phone" label="Phone" type="tel" autoComplete="tel" defaultValue={profile.phone ?? ''} maxLength={20} />
                <Field name="address" label="Address" autoComplete="street-address" defaultValue={profile.address ?? ''} maxLength={200} />
              </Sheet>
            )
          }
        >
          <Facts
            facts={[
              { label: 'Name', value: name },
              { label: 'Email', value: email },
              ...(profile
                ? [
                    { label: 'Phone', value: profile.phone ?? 'Not given' },
                    { label: 'Address', value: profile.address ?? 'Not given' },
                  ]
                : [{ label: 'Role', value: roleNames[actor.role] }]),
            ]}
          />
        </Panel>
        <Panel title="Password">
          <PanelBody>
            <Form action={changePasswordAction}>
              <PasswordField name="current" label="Current password" autoComplete="current-password" required maxLength={128} />
              <PasswordField
                name="password"
                label="New password"
                hint="At least 8 characters, with a letter and a number."
                autoComplete="new-password"
                required
                minLength={8}
                maxLength={128}
              />
              <SubmitButton>Change password</SubmitButton>
            </Form>
          </PanelBody>
        </Panel>
      </div>
    </SignedInFrame>
  );
}
