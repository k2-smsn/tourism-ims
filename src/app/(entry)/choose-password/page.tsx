import type { Metadata } from 'next';
import { findLink } from '@/modules/identity';
import { ButtonLink } from '@/ui/button';
import { PasswordField } from '@/ui/field';
import { Form, SubmitButton } from '@/ui/form';
import { StepFrame } from '../../_parts/step-frame';
import { choosePasswordAction } from '../actions';

export const metadata: Metadata = { title: 'Choose your password' };

export default async function ChoosePasswordPage({ searchParams }: PageProps<'/choose-password'>) {
  const { link } = await searchParams;
  const email = await findLink('choose_password', link);
  if (!email) {
    return (
      <StepFrame title="This link no longer works" intro="It has expired or was already used. If you were invited as staff, ask the administrator to send it again.">
        <ButtonLink href="/forgot-password">Get a new link</ButtonLink>
      </StepFrame>
    );
  }
  return (
    <StepFrame title="Choose your password" intro={`For ${email}. Every device that is signed in now will be signed out.`}>
      <Form action={choosePasswordAction}>
        <input type="hidden" name="link" value={String(link)} />
        <input type="email" name="email" value={email} autoComplete="username" readOnly hidden />
        <PasswordField
          name="password"
          label="New password"
          hint="At least 8 characters, with a letter and a number."
          autoComplete="new-password"
          required
          minLength={8}
          maxLength={128}
        />
        <SubmitButton>Save password</SubmitButton>
      </Form>
    </StepFrame>
  );
}
