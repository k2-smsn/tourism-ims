import type { Metadata } from 'next';
import { listPermissions } from '@/modules/access';
import { Line, Lines, Panel } from '@/ui/panel';
import { requirePageFor } from '../../_lib/session';
import { PageTitle, SignedInFrame } from '../../_parts/signed-in-frame';
import { setPermissionAction } from './actions';
import { PermissionSwitch } from './permission-switch';

export const metadata: Metadata = { title: 'Role permissions' };

export default async function PermissionsPage() {
  const actor = await requirePageFor('access.manage');
  const permissions = await listPermissions(actor);
  return (
    <SignedInFrame actor={actor}>
      <PageTitle intro="Each kind of work belongs to certain roles. Switch it off to take it away from a role for a while. A change counts right away.">
        Role permissions
      </PageTitle>
      <div className="grid max-w-3xl gap-8">
        <Panel>
          <Lines>
            {permissions.map(({ permission, label, roles }) => (
              <Line key={permission} className="justify-between">
                <span className="font-semibold">{label}</span>
                <span className="flex flex-wrap gap-x-6 gap-y-2">
                  {roles.map(({ role, name, allowed, fixed }) =>
                    fixed ? (
                      <span key={role} className="text-soft">
                        {name}, always
                      </span>
                    ) : (
                      <PermissionSwitch key={role} action={setPermissionAction} role={role} permission={permission} label={name} about={label} allowed={allowed} />
                    ),
                  )}
                </span>
              </Line>
            ))}
          </Lines>
        </Panel>
      </div>
    </SignedInFrame>
  );
}
