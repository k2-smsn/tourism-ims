import { readFile, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { Actor, Role } from '@/modules/access';
import { choosePassword, findActor, finishSignUp, inviteStaff, requestSignUp, signIn } from '@/modules/identity';
import { inviteFirstAdministrator } from '@/modules/identity/system';
import { environment } from '@/platform/environment';

export type ExamplePerson = Actor & { email: string };

const visitor = { address: '203.0.113.10' };
const linkIn = (text: string) => text.match(/link=([\w.-]+)/)?.[1] ?? '';

// Reads the newest email to this address from the mail folder, and removes it.
async function takeMail(email: string): Promise<string> {
  const folder = environment.mailFolder;
  for (const name of (await readdir(folder)).sort().reverse()) {
    const mail = JSON.parse(await readFile(join(folder, name), 'utf8')) as { to: string; text: string };
    if (mail.to !== email) continue;
    await rm(join(folder, name));
    return mail.text;
  }
  throw new Error(`No email arrived for ${email}.`);
}

async function enter(email: string, password: string): Promise<ExamplePerson> {
  const actor = await findActor(await signIn(visitor, { email, password }), visitor.address);
  if (!actor) throw new Error(`${email} could not sign in.`);
  return { ...actor, email };
}

const staff: { key: string; name: string; role: Role }[] = [
  { key: 'manager', name: 'Mara Villanueva', role: 'manager' },
  { key: 'planner', name: 'Jun Mercado', role: 'travel_staff' },
  { key: 'planner2', name: 'Bea Salonga', role: 'travel_staff' },
  { key: 'accounting', name: 'Paolo Lim', role: 'accounting' },
  { key: 'guide', name: 'Tala Ramos', role: 'tour_guide' },
  { key: 'guide2', name: 'Elio Cruz', role: 'tour_guide' },
];
const customers = [
  { key: 'lia', name: 'Lia Santos' },
  { key: 'marco', name: 'Marco Reyes' },
  { key: 'ines', name: 'Ines Aquino' },
  { key: 'theo', name: 'Theo Navarro' },
];

export type People = Record<string, ExamplePerson>;

export async function addPeople(password: string, administratorPassword: string): Promise<People> {
  const people: People = {};
  const adminEmail = 'admin@islaya.example';
  const invitation = await inviteFirstAdministrator({ name: 'Ada Reyes', email: adminEmail });
  await choosePassword(visitor, { link: linkIn(invitation), password: administratorPassword });
  const administrator = (people.administrator = await enter(adminEmail, administratorPassword));
  for (const { key, name, role } of staff) {
    const email = `${key}@islaya.example`;
    await inviteStaff(administrator, { name, email, role });
    await choosePassword(visitor, { link: linkIn(await takeMail(email)), password });
    people[key] = await enter(email, password);
  }
  for (const { key, name } of customers) {
    const email = `${key}@travelers.example`;
    // Each customer has an own address, because one address can ask for only a few links a day.
    await requestSignUp({ address: `198.51.100.${Object.keys(people).length}` }, { email });
    await finishSignUp(visitor, { link: linkIn(await takeMail(email)), name, password, agreed: 'yes' });
    people[key] = await enter(email, password);
  }
  return people;
}
