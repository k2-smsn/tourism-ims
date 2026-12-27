'use client';

import { useActionState } from 'react';
import { classes } from '@/ui/classes';
import type { FormAction } from '@/ui/form';

export function PermissionSwitch({ action, role, permission, label, about, allowed }: { action: FormAction; role: string; permission: string; label: string; about: string; allowed: boolean }) {
  const [state, run, pending] = useActionState(action, {});
  return (
    <form action={run} className="flex items-center gap-2.5">
      <input type="hidden" name="role" value={role} />
      <input type="hidden" name="permission" value={permission} />
      <input type="hidden" name="allowed" value={allowed ? 'no' : 'yes'} />
      <button
        type="submit"
        role="switch"
        aria-checked={allowed}
        aria-label={`${label}: ${about}`}
        disabled={pending}
        className={classes('flex h-7 w-12 items-center rounded-full p-1 transition-colors disabled:opacity-60', allowed ? 'bg-accent' : 'bg-track')}
      >
        <span className={classes('size-5 rounded-full bg-white shadow transition-transform', allowed && 'translate-x-5')} />
      </button>
      <span aria-hidden>{label}</span>
      {state.error && (
        <span role="alert" className="text-bad">
          {state.error}
        </span>
      )}
    </form>
  );
}
