'use client';

import { Eye, EyeOff } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { classes } from './classes';
import { useFormState } from './form';

const box =
  'w-full min-h-12 rounded-control border bg-surface px-4 py-2.5 text-ink placeholder:text-soft/70 transition-colors';

interface Basics {
  name: string;
  label: string;
  hint?: ReactNode;
}

// Puts together what every field shares: its label, its hint, and the message when it has to be corrected.
function useField({ name, hint }: Basics) {
  const id = useId();
  const state = useFormState();
  const error = state.field === name ? state.error : undefined;
  const value = state.values?.[name];
  const typed = typeof value === 'string' ? value : undefined;
  const describedBy = classes(hint ? `${id}-hint` : null, error ? `${id}-error` : null) || undefined;
  return { id, error, typed, attributes: { id, name, 'aria-invalid': error ? true : undefined, 'aria-describedby': describedBy } };
}

function useFocusOnError<Element extends HTMLElement>(error: string | undefined) {
  const element = useRef<Element>(null);
  const state = useFormState();
  useEffect(() => {
    if (error) element.current?.focus();
  }, [error, state]);
  return element;
}

function Frame({ id, label, hint, error, children }: { id: string; label: string; hint?: ReactNode; error?: string; children: ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="font-semibold">
        {label}
      </label>
      {children}
      {error && (
        <p id={`${id}-error`} role="alert" className="text-[0.9375rem] font-medium text-bad">
          {error}
        </p>
      )}
      {hint && (
        <p id={`${id}-hint`} className="text-[0.9375rem] text-soft">
          {hint}
        </p>
      )}
    </div>
  );
}

const edge = (error?: string) => (error ? 'border-bad' : 'border-line hover:border-soft');

export function Field({ label, hint, defaultValue, ...rest }: Basics & Omit<ComponentProps<'input'>, 'name' | 'id'>) {
  const { id, error, typed, attributes } = useField({ name: rest.name, label, hint });
  const element = useFocusOnError<HTMLInputElement>(error);
  return (
    <Frame id={id} label={label} hint={hint} error={error}>
      <input ref={element} type="text" {...rest} {...attributes} key={typed} defaultValue={typed ?? defaultValue} className={classes(box, edge(error))} />
    </Frame>
  );
}

export function TextArea({ label, hint, defaultValue, ...rest }: Basics & Omit<ComponentProps<'textarea'>, 'name' | 'id'>) {
  const { id, error, typed, attributes } = useField({ name: rest.name, label, hint });
  const element = useFocusOnError<HTMLTextAreaElement>(error);
  return (
    <Frame id={id} label={label} hint={hint} error={error}>
      <textarea ref={element} rows={4} {...rest} {...attributes} key={typed} defaultValue={typed ?? defaultValue} className={classes(box, edge(error))} />
    </Frame>
  );
}

export interface Option {
  value: string;
  label: string;
}

export function SelectField({
  label,
  hint,
  options,
  choose,
  defaultValue,
  ...rest
}: Basics & Omit<ComponentProps<'select'>, 'name' | 'id' | 'children'> & { options: Option[]; choose?: string }) {
  const { id, error, typed, attributes } = useField({ name: rest.name, label, hint });
  const element = useFocusOnError<HTMLSelectElement>(error);
  return (
    <Frame id={id} label={label} hint={hint} error={error}>
      <select ref={element} {...rest} {...attributes} key={typed} defaultValue={typed ?? defaultValue ?? ''} className={classes(box, edge(error))}>
        {choose !== undefined && <option value="">{choose}</option>}
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </Frame>
  );
}

// Takes a photo or a PDF. The browser never keeps a chosen file after an answer, so it has to be chosen again.
export function FileField({ label, hint, ...rest }: Basics & Omit<ComponentProps<'input'>, 'name' | 'id' | 'type'>) {
  const { id, error, attributes } = useField({ name: rest.name, label, hint });
  const element = useFocusOnError<HTMLInputElement>(error);
  return (
    <Frame id={id} label={label} hint={hint} error={error}>
      <input
        ref={element}
        {...rest}
        {...attributes}
        type="file"
        accept="image/jpeg,image/png,application/pdf"
        className={classes(box, edge(error), 'file:mr-4 file:rounded-full file:border-0 file:bg-sunken file:px-4 file:py-1.5 file:font-semibold file:text-ink')}
      />
    </Frame>
  );
}

export function PasswordField({ label, hint, ...rest }: Basics & Omit<ComponentProps<'input'>, 'name' | 'id' | 'type'>) {
  const { id, error, attributes } = useField({ name: rest.name, label, hint });
  const element = useFocusOnError<HTMLInputElement>(error);
  const [shown, setShown] = useState(false);
  const Icon = shown ? EyeOff : Eye;
  return (
    <Frame id={id} label={label} hint={hint} error={error}>
      <div className="relative">
        <input
          ref={element}
          {...rest}
          {...attributes}
          type={shown ? 'text' : 'password'}
          autoCapitalize="none"
          spellCheck={false}
          className={classes(box, edge(error), 'pr-14')}
        />
        <button
          type="button"
          aria-label={shown ? 'Hide password' : 'Show password'}
          onClick={() => setShown(!shown)}
          className="absolute inset-y-0 right-0 grid w-13 place-items-center rounded-control text-soft hover:text-ink"
        >
          <Icon aria-hidden size={20} />
        </button>
      </div>
    </Frame>
  );
}

export function CheckField({ name, label, value = 'yes', ...rest }: Omit<Basics, 'hint'> & Omit<ComponentProps<'input'>, 'name' | 'id' | 'type'>) {
  const { id, error, typed, attributes } = useField({ name, label });
  const element = useFocusOnError<HTMLInputElement>(error);
  // After a mistake the box shows what was sent, and a box that was left empty is not part of what was sent.
  const answered = useFormState().values !== undefined;
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="flex items-start gap-3">
        <input
          ref={element}
          type="checkbox"
          {...rest}
          {...attributes}
          key={`${answered} ${typed}`}
          value={value}
          defaultChecked={answered ? typed === value : rest.defaultChecked}
          className="mt-0.5 size-5.5 shrink-0 accent-accent"
        />
        <span>{label}</span>
      </label>
      {error && (
        <p id={`${id}-error`} role="alert" className="text-[0.9375rem] font-medium text-bad">
          {error}
        </p>
      )}
    </div>
  );
}
