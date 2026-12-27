import { eq } from 'drizzle-orm';
import { requirePermission, type Actor } from '@/modules/access';
import { record, type Person } from '@/modules/audit';
import { change, database, type Change } from '@/platform/database';
import { optional, readPhone, readText } from '@/platform/input';
import { customers, type Customer } from './tables';

export type OwnProfile = Pick<Customer, 'name' | 'email' | 'phone' | 'address'>;

export async function readOwnProfile(actor: Actor): Promise<OwnProfile> {
  requirePermission(actor, 'profile.own');
  const [customer] = await database().select().from(customers).where(eq(customers.accountId, actor.accountId));
  if (!customer) throw new Error('A customer account has no customer.');
  const { name, email, phone, address } = customer;
  return { name, email, phone, address };
}

// The name and the email stay, because they are printed on tickets and used to sign in. Travel staff correct a name.
export async function editOwnProfile(actor: Actor, input: { phone: unknown; address: unknown }): Promise<void> {
  requirePermission(actor, 'profile.own');
  const details = {
    phone: optional(input.phone, (value) => readPhone(value)),
    address: optional(input.address, (value) => readText(value, 'address', 'address', 200)),
  };
  await change(async (tx) => {
    const [customer] = await tx.select().from(customers).where(eq(customers.accountId, actor.accountId)).for('update');
    if (!customer) throw new Error('A customer account has no customer.');
    await tx.update(customers).set(details).where(eq(customers.id, customer.id));
    record(tx, actor, {
      action: 'Edit own details',
      subject: 'Customers',
      subjectId: customer.id,
      summary: `${customer.name} edited their details`,
      before: { phone: customer.phone, address: customer.address },
      after: details,
      hidden: ['address'],
    });
  });
}

// The email was just proven, so a customer that staff added earlier with this email is the same person.
export async function onCustomerSignedUp(
  tx: Change,
  who: Person,
  { accountId, name, email }: { accountId: number; name: string; email: string },
): Promise<void> {
  const [customer] = await tx
    .insert(customers)
    .values({ accountId, name, email })
    .onConflictDoUpdate({ target: customers.email, set: { accountId, name } })
    .returning();
  record(tx, who, {
    action: 'Add customer',
    subject: 'Customers',
    subjectId: customer?.id,
    summary: `${name} became a customer with an account`,
  });
}
