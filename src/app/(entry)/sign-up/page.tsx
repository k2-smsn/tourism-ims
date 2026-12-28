import type { Metadata } from 'next';
import { Link } from '@/ui/link';
import { redirect } from 'next/navigation';
import { Field } from '@/ui/field';
import { Form, SubmitButton } from '@/ui/form';
import { homeOf } from '../../_lib/places';
import { signedIn } from '../../_lib/session';
import { linkLook, StepFrame } from '../../_parts/step-frame';
import { requestSignUpAction } from '../actions';

export const metadata: Metadata = { title: 'Create an account' };

export default async function SignUpPage({ searchParams }: PageProps<'/sign-up'>) {
  const actor = await signedIn();
  if (actor) redirect(homeOf(actor));
  if ((await searchParams).sent) {
    return (
      <StepFrame
        title="Check your email"
        intro="We sent you a link to finish your account. It works for 24 hours."
        after={
          <p>
            Nothing there? Look in the spam folder, or{' '}
            <Link className={linkLook} href="/sign-up">
              try again
            </Link>
            .
          </p>
        }
      />
    );
  }
  return (
    <StepFrame
      title="Create an account"
      intro="Start with your email. We send a link to make sure it is yours."
      after={
        <p>
          Already have one?{' '}
          <Link className={linkLook} href="/sign-in">
            Sign in
          </Link>
        </p>
      }
    >
      <Form action={requestSignUpAction}>
        <Field name="email" label="Email" type="email" autoComplete="email" required maxLength={150} />
        <SubmitButton>Send me the link</SubmitButton>
      </Form>
    </StepFrame>
  );
}
