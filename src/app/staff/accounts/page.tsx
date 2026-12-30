import type { Metadata } from 'next';
import { roleNames, ROLES, STAFF_ROLES, type Actor } from '@/modules/access';
import { findAccount, INVITATION_DAYS, listAccounts, type AccountStatus, type AccountView } from '@/modules/identity';
import { plural, showDay, showMoment } from '@/platform/words';
import { Field, SelectField } from '@/ui/field';
import { Empty, Facts, LineLink, Lines, Panel } from '@/ui/panel';
import { Sheet } from '@/ui/sheet';
import { Status, type Tone } from '@/ui/status';
import { idOf, pageNumber, valueOf, withQuery } from '../../_lib/query';
import { requirePageFor } from '../../_lib/session';
import { Choices, Pages, SearchBox } from '../../_parts/filters';
import { PageTitle, SignedInFrame } from '../../_parts/signed-in-frame';
import { SplitView } from '../../_parts/split-view';
import { changeRoleAction, closeAccountAction, inviteStaffAction, reopenAccountAction, sendPasswordLinkAction } from './actions';

export const metadata: Metadata = { title: 'Accounts' };

const path = '/staff/accounts';
const states: Record<AccountStatus, { tone: Tone; label: string }> = {
  active: { tone: 'good', label: 'Open' },
  invited: { tone: 'waiting', label: 'Invited' },
  inactive: { tone: 'over', label: 'Closed' },
};
const staffOptions = STAFF_ROLES.map((role) => ({ value: role, label: roleNames[role] }));

export default async function AccountsPage({ searchParams }: PageProps<'/staff/accounts'>) {
  const actor = await requirePageFor('accounts.manage');
  const query = await searchParams;
  const { accounts, total, page, pages } = await listAccounts(actor, {
    search: valueOf(query, 'search'),
    role: valueOf(query, 'role'),
    status: valueOf(query, 'status'),
    page: pageNumber(query),
  });
  const id = idOf(query);
  const chosen = id ? await findAccount(actor, id) : null;

  return (
    <SignedInFrame actor={actor}>
      <PageTitle
        intro="Staff join by invitation and choose their own password."
        action={
          <Sheet open="Invite staff" title="Invite staff" intro={`They get an email with a link that works for ${INVITATION_DAYS} days.`} action={inviteStaffAction} submit="Send the invitation">
            <Field name="name" label="Name" autoComplete="off" required maxLength={80} />
            <Field name="email" label="Work email" type="email" autoComplete="off" required maxLength={150} />
            <SelectField name="role" label="Role" options={staffOptions} choose="Choose a role" required />
          </Sheet>
        }
      >
        Accounts
      </PageTitle>
      <SplitView
        back={withQuery(path, query, { id: '' })}
        empty="Choose an account to see its details."
        detail={chosen && <AccountDetail actor={actor} account={chosen} />}
        list={
          <>
            <SearchBox
              path={path}
              query={query}
              label="Search name or email"
              keep={['status']}
              menus={[{ name: 'role', label: 'Role', options: [{ value: '', label: 'Every role' }, ...ROLES.map((role) => ({ value: role, label: roleNames[role] }))] }]}
            />
            <Choices
              path={path}
              query={query}
              name="status"
              label="State"
              options={[{ value: '', label: 'Any state' }, ...Object.entries(states).map(([value, { label }]) => ({ value, label }))]}
            />
            <Panel note={plural(total, 'account')}>
              {accounts.length === 0 ? (
                <Empty title="No accounts found">Change the search or the filters.</Empty>
              ) : (
                <Lines>
                  {accounts.map((account) => (
                    <LineLink key={account.id} href={withQuery(path, query, { id: String(account.id) })} current={account.id === chosen?.id}>
                      <span className="flex items-center justify-between gap-3">
                        <span className="min-w-0">
                          <span className="block truncate font-semibold">{account.name}</span>
                          <span className="block truncate text-[0.9375rem] text-soft">{roleNames[account.role]}</span>
                        </span>
                        <Status tone={states[account.status].tone}>{states[account.status].label}</Status>
                      </span>
                    </LineLink>
                  ))}
                </Lines>
              )}
            </Panel>
            <Pages path={path} query={query} page={page} pages={pages} />
          </>
        }
      />
    </SignedInFrame>
  );
}

function AccountDetail({ actor, account }: { actor: Actor; account: AccountView }) {
  const { tone, label } = states[account.status];
  const own = account.id === actor.accountId;
  const hidden = <input type="hidden" name="accountId" value={account.id} />;
  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center gap-3 px-1">
        <h2 className="text-2xl">{account.name}</h2>
        <Status tone={tone}>{label}</Status>
      </div>
      <Panel>
        <Facts
          facts={[
            { label: 'Email', value: account.email },
            { label: 'Role', value: roleNames[account.role] },
            { label: 'Last sign-in', value: account.lastSignInAt ? showMoment(account.lastSignInAt) : 'Never' },
            { label: 'Added', value: showDay(account.createdAt) },
          ]}
        />
      </Panel>
      {own ? (
        <p className="px-1 text-soft">This is your own account. Another administrator has to change it.</p>
      ) : (
        <div className="flex flex-wrap gap-3" key={`${account.id} ${account.status} ${account.role}`}>
          {account.status !== 'inactive' && (
            <Sheet
              open={account.status === 'invited' ? 'Send the invitation again' : 'Send a password link'}
              look="quiet"
              size="small"
              title={account.status === 'invited' ? 'Send the invitation again?' : 'Send a password link?'}
              intro={`It goes to ${account.email}. Links that were sent before stop working.`}
              action={sendPasswordLinkAction}
              submit="Send the link"
            >
              {hidden}
            </Sheet>
          )}
          {account.role !== 'customer' && (
            <Sheet open="Change role" look="quiet" size="small" title={`Change the role of ${account.name}`} intro="It counts right away, also where they are signed in. Somebody with open work has to hand it over first." action={changeRoleAction} submit="Save role">
              {hidden}
              <SelectField name="role" label="Role" options={staffOptions} defaultValue={account.role} required />
            </Sheet>
          )}
          {account.status === 'inactive' ? (
            <Sheet open="Open the account" look="quiet" size="small" title={`Open the account of ${account.name}?`} intro="They can sign in with the password they had. Somebody who never chose one needs a new invitation." action={reopenAccountAction} submit="Open the account">
              {hidden}
            </Sheet>
          ) : (
            <Sheet open="Close the account" look="danger" size="small" danger title={`Close the account of ${account.name}?`} intro="They are signed out everywhere and cannot sign in. You can open it again later." action={closeAccountAction} submit="Close the account">
              {hidden}
            </Sheet>
          )}
        </div>
      )}
    </div>
  );
}
