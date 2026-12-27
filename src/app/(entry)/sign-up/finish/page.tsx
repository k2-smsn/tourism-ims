import type { Metadata } from 'next';
import { findLink } from '@/modules/identity';
import { ButtonLink } from '@/ui/button';
import { CheckField, Field, PasswordField } from '@/ui/field';
import { Form, SubmitButton } from '@/ui/form';
import { StepFrame } from '../../../_parts/step-frame';
import { finishSignUpAction } from '../../actions';

export const metadata: Metadata = { title: 'Finish your account' };

export default async function FinishSignUpPage({ searchParams }: PageProps<'/sign-up/finish'>) {
  const { link } = await searchParams;
  const email = await findLink('sign_up', link);
  if (!email) {
    return (
      <StepFrame title="This link no longer works" intro="It has expired or was already used.">
        <ButtonLink href="/sign-up">Get a new link</ButtonLink>
      </StepFrame>
    );
  }
  return (
    <StepFrame title="Nice to meet you" intro={`One more step for ${email}.`}>
      <Form action={finishSignUpAction}>
        <input type="hidden" name="link" value={String(link)} />
        <Field name="name" label="Your name" autoComplete="name" required maxLength={80} />
        <PasswordField
          name="password"
          label="Password"
          hint="At least 8 characters, with a letter and a number."
          autoComplete="new-password"
          required
          minLength={8}
          maxLength={128}
        />
        <CheckField name="agreed" label="Islaya may use my details and travel papers to prepare my trips, and for nothing else." required />
        <SubmitButton>Create my account</SubmitButton>
      </Form>
    </StepFrame>
  );
}
