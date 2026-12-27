'use client';

import { useId } from 'react';
import type { Option } from './field';
import { useFormState } from './form';

// Several choices that belong together, each of them on or off.
export function CheckGroup({ name, label, options, chosen = [] }: { name: string; label: string; options: Option[]; chosen?: readonly string[] }) {
  const id = useId();
  const { field, error, values } = useFormState();
  // After a mistake the boxes show what was sent, also when nothing was ticked.
  const ticked = values ? [values[name] ?? []].flat() : chosen;
  return (
    <fieldset aria-describedby={field === name ? id : undefined}>
      <legend className="mb-1.5 font-semibold">{label}</legend>
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        {options.map(({ value, label: text }) => (
          <label key={value} className="flex min-h-8 items-center gap-2.5">
            <input type="checkbox" name={name} value={value} key={String(ticked.includes(value))} defaultChecked={ticked.includes(value)} className="size-5 accent-accent" />
            {text}
          </label>
        ))}
      </div>
      {field === name && (
        <p id={id} role="alert" className="mt-1 text-[0.9375rem] font-medium text-bad">
          {error}
        </p>
      )}
    </fieldset>
  );
}
