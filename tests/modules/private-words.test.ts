import { sql } from 'drizzle-orm';
import { expect, it } from 'vitest';
import { runJobs } from '@/jobs';
import { bookTrip, requestChange } from '@/modules/bookings';
import { askForQuotation, declineQuotation } from '@/modules/quotations';
import { addTraveler, sendDocument } from '@/modules/travelers';
import { addTrip, comingDay, PHOTO, shownPrice } from '../support/shop';
import { addPerson, daysLater, one, rows } from '../support/world';

// Every column that can hold text is in one of these lists, so nobody adds a place for private words without deciding
// whether they go or stay.

// Empty some time after the trip, or the whole row is gone.
const DELETED = [
  'account_links.code_hash', 'account_links.email', 'attempts.address', 'attempts.email_hash', 'attempts.kind', 'bookings.note',
  'change_requests.reason', 'quotations.decline_reason', 'quotations.wishes', 'sessions.code_hash', 'traveler_documents.file_key',
  'traveler_documents.kind', 'traveler_documents.reason', 'travelers.emergency_contact', 'travelers.needs', 'travelers.passport_number',
];

const KEPT = {
  'Who somebody is and how to reach them': [
    'accounts.email', 'accounts.name', 'customers.address', 'customers.email', 'customers.name', 'customers.phone', 'suppliers.contact',
    'suppliers.email', 'suppliers.name', 'suppliers.phone', 'travelers.name',
  ],
  'What the office writes about its work': [
    'bookings.cancel_reason', 'change_requests.answer', 'customers.note', 'departure_messages.author', 'departure_messages.text',
    'departures.cancel_reason', 'invoice_lines.label', 'invoices.title', 'leaves.answer', 'order_tasks.reference', 'order_tasks.skip_reason',
    'order_tasks.title', 'payment_proofs.checked_by', 'payment_proofs.reason', 'quotations.plan', 'refunds.reason', 'refunds.reference',
    'service_orders.hold_reason', 'service_tasks.title', 'services.description', 'services.name', 'services.place', 'services.scene',
    'services.summary', 'settings.value', 'suppliers.note',
  ],
  'What proves a payment': ['files.key', 'payment_proofs.file_key', 'payment_proofs.reference', 'payment_proofs.sent_by', 'payments.reference', 'payments.source'],
  'What nobody may change': [
    'audit_entries.action', 'audit_entries.address', 'audit_entries.changes', 'audit_entries.mark', 'audit_entries.person', 'audit_entries.previous_mark',
    'audit_entries.role', 'audit_entries.subject', 'audit_entries.summary', 'audit_tip.mark',
  ],
  'What only the system reads': ['accounts.password_hash', 'accounts.role', 'settings.key', 'withheld_permissions.permission', 'withheld_permissions.role'],
  'What people say about a visit or a leave, and the messages they got': [
    'appointments.cancel_reason', 'appointments.topic', 'leaves.reason', 'notifications.email', 'notifications.occasion', 'notifications.path',
    'notifications.text', 'notifications.title',
  ],
};

it('every place for words is deleted some time, or stays for a reason', async () => {
  const real = await rows<{ name: string }>(sql`
    SELECT table_name || '.' || column_name AS name FROM information_schema.columns
    WHERE table_schema = 'public' AND data_type IN ('text', 'character varying', 'json', 'jsonb') AND table_name <> 'applied_changes'`);
  expect([...DELETED, ...Object.values(KEPT).flat()].sort()).toEqual(real.map(({ name }) => name).sort());
});

it('the jobs empty every place that is said to be deleted', async () => {
  const customer = await addPerson('customer');
  const person = { name: 'Lia Santos', birthdate: '1990-04-12', passportNumber: 'P1234567A', passportExpiresOn: comingDay(900), needs: 'No fish', emergencyContact: 'Ana Santos' };
  const serviceId = await addTrip('any_date', { documents: ['passport'] });
  const bookingId = await bookTrip(customer, { serviceId, price: await shownPrice(serviceId), departureId: '', startsOn: comingDay(60), people: '1', note: 'A quiet room' });
  await addTraveler(customer, { ...person, bookingId });
  const { id: travelerId } = await one<{ id: string }>(sql`SELECT max(id) AS id FROM travelers`);
  await sendDocument(customer, { travelerId, kind: 'passport', file: PHOTO });
  // The office found something wrong with it.
  await rows(sql`UPDATE traveler_documents SET status = 'rejected', reason = 'Too dark'`);
  await requestChange(customer, { bookingId, kind: 'cancel', departureId: '', startsOn: '', reason: 'An illness' });
  const wish = { serviceId: await addTrip('on_request'), startsOn: comingDay(40), days: '3', people: '4', wishes: 'Calm' };
  await declineQuotation(customer, { quotationId: await askForQuotation(customer, wish), reason: 'Too far' });
  await rows(sql`INSERT INTO sessions (code_hash, account_id, last_seen_at) VALUES ('x', ${customer.accountId}, now() - interval '2 days')`);
  await rows(sql`INSERT INTO account_links (code_hash, purpose, email, expires_at) VALUES ('x', 'sign_up', 'x@islaya.example', now() - interval '2 days')`);
  await rows(sql`INSERT INTO attempts (kind, email_hash, address, created_at) VALUES ('password', 'x', '203.0.113.7', now() - interval '2 days')`);

  const filled = async () => {
    const found: string[] = [];
    for (const name of DELETED) {
      const [table = '', column = ''] = name.split('.');
      const { total } = await one<{ total: number }>(sql`SELECT count(${sql.identifier(column)})::int AS total FROM ${sql.identifier(table)}`);
      if (total > 0) found.push(name);
    }
    return found;
  };
  expect(await filled()).toEqual(DELETED);
  expect(Object.values(await daysLater(400, () => runJobs()))).not.toContain('failed');
  expect(await filled()).toEqual([]);
});
