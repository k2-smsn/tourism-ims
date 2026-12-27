import type { Person } from '@/modules/audit';
import type { Change } from '@/platform/database';

// What can happen, and what is told about it.
export interface Events {
  'customer signed up': { accountId: number; name: string; email: string };
}

type Listener<Name extends keyof Events> = (tx: Change, who: Person, event: Events[Name]) => Promise<void>;

// Who reacts to what, in this order. The module that announces something does not know who listens.
// A listener is loaded when it is needed, because it may use the module that announced.
const listeners: { [Name in keyof Events]: (() => Promise<Listener<Name>>)[] } = {
  'customer signed up': [async () => (await import('@/modules/customers')).onCustomerSignedUp],
};

// Tells every listener inside the change that is being made. When one of them refuses, nothing is saved.
export async function announce<Name extends keyof Events>(tx: Change, who: Person, name: Name, event: Events[Name]): Promise<void> {
  for (const load of listeners[name]) {
    const listener = await load();
    await listener(tx, who, event);
  }
}
