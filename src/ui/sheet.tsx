'use client';

import { X } from 'lucide-react';
import { useCallback, useId, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { Button } from './button';
import { Form, SubmitButton, type FormAction } from './form';

type Trigger = Pick<ComponentProps<typeof Button>, 'look' | 'size' | 'className'>;

// A step that is asked for only when it is needed. It opens above the page and gives the page back when it is done.
export function Sheet({
  open: label,
  title,
  intro,
  action,
  submit,
  danger = false,
  children,
  ...trigger
}: Trigger & { open: ReactNode; title: string; intro?: ReactNode; action: FormAction; submit: string; danger?: boolean; children?: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  // A new number gives an empty form the next time the sheet opens.
  const [visit, setVisit] = useState(0);
  const close = useCallback(() => {
    dialog.current?.close();
    setVisit((number) => number + 1);
  }, []);

  return (
    <>
      <Button {...trigger} onClick={() => dialog.current?.showModal()}>
        {label}
      </Button>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        className="m-0 mt-auto max-h-[92dvh] w-full max-w-none overflow-y-auto rounded-t-3xl bg-raised p-6 text-ink sm:m-auto sm:max-w-lg sm:rounded-3xl sm:p-8"
      >
        <div className="mb-5 flex items-start justify-between gap-4">
          <h2 id={titleId} className="text-2xl">
            {title}
          </h2>
          <button type="button" aria-label="Close" onClick={close} className="grid size-10 shrink-0 place-items-center rounded-full bg-sunken text-soft hover:text-ink">
            <X aria-hidden size={20} />
          </button>
        </div>
        {intro && <p className="mb-5 text-soft">{intro}</p>}
        <Form key={visit} action={action} onDone={close}>
          {children}
          <SubmitButton look={danger ? 'danger' : 'main'}>{submit}</SubmitButton>
        </Form>
      </dialog>
    </>
  );
}
