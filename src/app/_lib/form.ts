import 'server-only';
import { refresh } from 'next/cache';
import { Refusal } from '@/platform/refusal';
import type { FormState } from '@/ui/form';

// The fields of a form. A field that was sent more than once stays a list, which every module refuses.
export function fieldsOf(form: FormData): Record<string, unknown> {
  const fields: Record<string, unknown> = {};
  for (const name of new Set(form.keys())) {
    if (name.startsWith('$')) continue;
    const values = form.getAll(name);
    fields[name] = values.length === 1 ? values[0] : values;
  }
  return fields;
}

// The content of an uploaded file. Anything else is passed on as it is, and the module refuses it.
export async function bytesOf(value: unknown): Promise<unknown> {
  return value instanceof File ? new Uint8Array(await value.arrayBuffer()) : value;
}

const SECRET = /password|current|link/;

// Runs a form and turns a refusal into a message. The text that `work` returns is the confirmation.
export async function answer(form: FormData, work: (fields: Record<string, unknown>) => Promise<string | void>): Promise<FormState> {
  const fields = fieldsOf(form);
  try {
    const done = (await work(fields)) ?? '';
    refresh();
    return { done };
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    const isText = (value: unknown) => typeof value === 'string';
    const typed = Object.entries(fields).filter(
      ([name, value]) => !SECRET.test(name) && (isText(value) || (Array.isArray(value) && value.every(isText))),
    );
    return { error: error.message, field: error.field, values: Object.fromEntries(typed) as FormState['values'] };
  }
}
