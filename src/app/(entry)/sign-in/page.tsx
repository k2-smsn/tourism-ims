import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Field, PasswordField } from '@/ui/field';
import { Form, SubmitButton } from '@/ui/form';
import { homeOf } from '../../_lib/places';
import { signedIn } from '../../_lib/session';
import { linkLook, StepFrame } from '../../_parts/step-frame';
import { signInAction } from '../actions';

export const metadata: Metadata = { title: 'Sign in' };

export default async function SignInPage({ searchParams }: PageProps<'/sign-in'>) {
  const actor = await signedIn();
  if (actor) redirect(homeOf(actor));
  const { notice } = await searchParams;
  return (
    <StepFrame
      title="Sign in"
      notice={notice === 'password' ? 'Your new password is saved. Sign in with it.' : undefined}
      after={
        <>
          <p>
            <Link className={linkLook} href="/forgot-password">
              Forgot your password?
            </Link>
          </p>
          <p>
            New here?{' '}
            <Link className={linkLook} href="/sign-up">
              Create an account
            </Link>
          </p>
        </>
      }
    >
      <Form action={signInAction}>
        <Field name="email" label="Email" type="email" autoComplete="username" required maxLength={150} />
        <PasswordField name="password" label="Password" autoComplete="current-password" required maxLength={128} />
        <SubmitButton>Sign in</SubmitButton>
      </Form>
    </StepFrame>
  );
}
