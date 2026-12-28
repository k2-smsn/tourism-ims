import type { Metadata } from 'next';
import { Link } from '@/ui/link';
import { Field } from '@/ui/field';
import { Form, SubmitButton } from '@/ui/form';
import { linkLook, StepFrame } from '../../_parts/step-frame';
import { requestPasswordLinkAction } from '../actions';

export const metadata: Metadata = { title: 'Choose a new password' };

export default async function ForgotPasswordPage({ searchParams }: PageProps<'/forgot-password'>) {
  const back = (
    <p>
      <Link className={linkLook} href="/sign-in">
        Back to sign in
      </Link>
    </p>
  );
  if ((await searchParams).sent) {
    return (
      <StepFrame
        title="Check your email"
        intro="If this email has an open account, a link to choose a new password is on its way. It works for one hour."
        after={back}
      />
    );
  }
  return (
    <StepFrame title="Forgot your password?" intro="Enter your email and we send you a link to choose a new one." after={back}>
      <Form action={requestPasswordLinkAction}>
        <Field name="email" label="Email" type="email" autoComplete="username" required maxLength={150} />
        <SubmitButton>Send me the link</SubmitButton>
      </Form>
    </StepFrame>
  );
}
