import type { Metadata } from 'next';
import { roleNames } from '@/modules/access';
import { readOwnAccount } from '@/modules/identity';
import { PasswordField } from '@/ui/field';
import { Form, SubmitButton } from '@/ui/form';
import { Facts, Panel, PanelBody } from '@/ui/panel';
import { requireActor } from '../_lib/session';
import { PageTitle, SignedInFrame } from '../_parts/signed-in-frame';
import { changePasswordAction } from './actions';

export const metadata: Metadata = { title: 'Your account' };

export default async function AccountPage() {
  const actor = await requireActor();
  const { name, email } = await readOwnAccount(actor);
  return (
    <SignedInFrame actor={actor}>
      <PageTitle>Your account</PageTitle>
      <div className="grid max-w-xl gap-10">
        <Panel title="Details">
          <Facts
            facts={[
              { label: 'Name', value: name },
              { label: 'Email', value: email },
              { label: 'Role', value: roleNames[actor.role] },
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
