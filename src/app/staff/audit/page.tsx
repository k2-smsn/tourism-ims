import type { Metadata } from 'next';
import { roleNames, type Role } from '@/modules/access';
import { checkAuditTrail, listAuditEntries, type EntryView } from '@/modules/audit-trail';
import { ButtonLink } from '@/ui/button';
import { Empty, Lines, Panel } from '@/ui/panel';
import { pageNumber, valueOf, withQuery } from '../../_lib/query';
import { requirePageFor } from '../../_lib/session';
import { plural, showMoment } from '../../_lib/words';
import { Pages, SearchBox } from '../../_parts/filters';
import { PageTitle, SignedInFrame } from '../../_parts/signed-in-frame';

export const metadata: Metadata = { title: 'Audit trail' };

const path = '/staff/audit';

export default async function AuditPage({ searchParams }: PageProps<'/staff/audit'>) {
  const actor = await requirePageFor('audit.view');
  const query = await searchParams;
  const { entries, subjects, total, page, pages } = await listAuditEntries(actor, {
    search: valueOf(query, 'search'),
    subject: valueOf(query, 'subject'),
    page: pageNumber(query),
  });
  const checked = valueOf(query, 'check') === 'yes';
  const problem = checked ? await checkAuditTrail(actor) : null;
  return (
    <SignedInFrame actor={actor}>
      <PageTitle
        intro="Who did what, and when. Nobody can edit or delete an entry."
        action={
          <ButtonLink href={withQuery(path, query, { check: 'yes' })} look="quiet" prefetch={false}>
            Check that nothing is missing
          </ButtonLink>
        }
      >
        Audit trail
      </PageTitle>
      <div className="grid gap-5">
        {checked && (
          <p role="status" className={`rounded-control px-4 py-3 ${problem ? 'bg-bad-soft text-bad' : 'bg-good-soft text-good'}`}>
            {problem ?? 'The trail is whole. No entry was changed or deleted.'}
          </p>
        )}
        <SearchBox
          path={path}
          query={query}
          label="Search a name or what happened"
          menus={[{ name: 'subject', label: 'Subject', options: [{ value: '', label: 'Everything' }, ...subjects.map((subject) => ({ value: subject, label: subject }))] }]}
        />
        <Panel note={plural(total, 'entry', 'entries')}>
          {entries.length === 0 ? <Empty title="Nothing found">Change the search or the subject.</Empty> : <Lines>{entries.map((entry) => <EntryLine key={entry.id} entry={entry} />)}</Lines>}
        </Panel>
        <Pages path={path} query={query} page={page} pages={pages} />
      </div>
    </SignedInFrame>
  );
}

const shown = (value: EntryView['changes'][number]['from']) => (value === null || value === '' ? 'empty' : String(value));

function EntryLine({ entry }: { entry: EntryView }) {
  const role = roleNames[entry.role as Role] ?? 'System';
  return (
    <li className="px-5 py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6">
        <p className="font-semibold">{entry.summary}</p>
        <time dateTime={entry.happenedAt.toISOString()} className="text-[0.9375rem] text-soft">
          {showMoment(entry.happenedAt)}
        </time>
      </div>
      <p className="text-[0.9375rem] text-soft">
        {entry.action} by {entry.person}
        {entry.person !== role && `, ${role}`}
        {entry.address && ` from ${entry.address}`}
      </p>
      {entry.changes.length > 0 && (
        <ul className="mt-2 grid gap-1 text-[0.9375rem]">
          {entry.changes.map(({ field, from, to }) => (
            <li key={field} className="break-words">
              <span className="text-soft">{field}:</span> {shown(from)} <span className="text-soft">became</span> {shown(to)}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
