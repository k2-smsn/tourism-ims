import type { Metadata } from 'next';
import { ButtonLink } from '@/ui/button';
import { StepFrame } from './_parts/step-frame';

export const metadata: Metadata = { title: 'Page not found' };

export default function NotFound() {
  return (
    <StepFrame title="There is nothing here" intro="The address may be wrong, or this page is not part of your role.">
      <ButtonLink href="/sign-in">Go to my start page</ButtonLink>
    </StepFrame>
  );
}
