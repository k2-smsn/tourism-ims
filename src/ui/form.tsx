'use client';

import { createContext, use, useActionState, useEffect, useRef, useState, type ReactNode } from 'react';
import { useFormStatus } from 'react-dom';
import { Button } from './button';
import { classes } from './classes';

export interface FormState {
  done?: string;
  error?: string;
  // The field that has to be corrected, when there is one.
  field?: string;
  // What was typed, so a mistake does not empty the form. Passwords are never sent back.
  values?: Record<string, string | string[]>;
}
export type FormAction = (state: FormState, form: FormData) => Promise<FormState>;

const Current = createContext<FormState>({});
export const useFormState = () => use(Current);

export function Form({ action, children, className, onDone }: { action: FormAction; children: ReactNode; className?: string; onDone?: () => void }) {
  const [state, run] = useActionState(action, {});
  const message = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (state.done !== undefined) onDone?.();
    // The message can be far above the button that was pressed, so it is brought into view and read aloud.
    if (state.error && !state.field) message.current?.focus();
    // `state` is a new object after every answer, also when the text is the same.
  }, [state, onDone]);

  return (
    <Current value={state}>
      <form action={run} className={classes('grid gap-5', className)}>
        {state.error && !state.field && (
          <p ref={message} role="alert" tabIndex={-1} className="rounded-control bg-bad-soft px-4 py-3 text-bad outline-none">
            {state.error}
          </p>
        )}
        {state.done && !onDone && (
          <p role="status" className="rounded-control bg-good-soft px-4 py-3 text-good">
            {state.done}
          </p>
        )}
        {children}
        <Patience />
      </form>
    </Current>
  );
}

const LONG = 3_000;

// Says why nothing happens yet. After a quiet time the first step has to wake the database.
function Patience() {
  const { pending } = useFormStatus();
  return pending ? <LongWait /> : null;
}

function LongWait() {
  const [long, setLong] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLong(true), LONG);
    return () => clearTimeout(timer);
  }, []);
  return (
    <p role="status" className={long ? 'text-soft' : 'sr-only'}>
      {long && 'Still working. After a quiet time the first step can take half a minute.'}
    </p>
  );
}

export function SubmitButton({ children, ...rest }: Omit<Parameters<typeof Button>[0], 'type' | 'disabled'>) {
  const { pending } = useFormStatus();
  return (
    <Button {...rest} type="submit" aria-disabled={pending} disabled={pending}>
      {children}
      {pending && <span aria-hidden className="size-4 animate-spin rounded-full border-2 border-current border-r-transparent" />}
    </Button>
  );
}
