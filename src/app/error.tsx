'use client';

import { Button } from '@/ui/button';
import { StepFrame } from './_parts/step-frame';

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <StepFrame title="Something went wrong" intro="Nothing was saved. Please try again. If it happens a second time, contact the office.">
      <Button onClick={reset}>Try again</Button>
    </StepFrame>
  );
}
