import { LoadingRegion } from '@/components/loading-region.tsx';
import {
  Button,
  Checkbox,
  Field,
  Input,
  JsonForm,
  Modal,
  Panel,
} from '@/components/ui.tsx';
import { useSession } from '@/lib/session.ts';
import { memberResource } from '@/routes/api/shared/resource.ts';
import {
  listAdministratorInvitations,
  listAdministrators,
} from '@/routes/api/team/functions/index.ts';
import { staffPages } from '@shared/staff-pages.ts';
import { useState } from 'react';
import { type LoaderFunctionArgs, useLoaderData } from 'react-router';

export async function loader(args: LoaderFunctionArgs) {
  return {
    team: await memberResource(args, '/api/admin/team', listAdministrators),
    invites: await memberResource(
      args,
      '/api/admin/invites',
      listAdministratorInvitations,
    ).catch((): null => null),
  };
}

function PageGrants({ selected = [] }: { selected?: string[] }) {
  return (
    <fieldset className="staff-grants">
      <legend>Page access</legend>
      <div>
        {staffPages.map(([key, label]) => (
          <Checkbox
            key={key}
            name="pages"
            value={key}
            defaultChecked={selected.includes(key)}
            label={label}
          />
        ))}
      </div>
    </fieldset>
  );
}

export default function Team() {
  const { team, invites } = useLoaderData<typeof loader>();
  const session = useSession();
  type TeamMember = NonNullable<typeof team>[number];
  type Invitation = NonNullable<typeof invites>['invites'][number];
  const [dialog, setDialog] = useState<
    'add' | 'invite' | TeamMember | Invitation | null
  >(null);
  const manager = Boolean(session.user?.canManageTeam);
  const access = (pages: string[] = [], owner = 0) =>
    owner
      ? 'All pages'
      : staffPages
          .filter(([key]) => pages.includes(key))
          .map(([, label]) => label)
          .join(', ') || 'No pages assigned';
  const editing = dialog && typeof dialog === 'object';
  const isInvitation = editing && 'expires_at' in dialog;
  const title =
    dialog === 'add'
      ? 'Add administrator'
      : dialog === 'invite'
        ? 'Create invitation'
        : isInvitation
          ? 'Manage invitation'
          : 'Edit page access';
  const endpoint =
    dialog === 'add'
      ? '/api/admin/team'
      : dialog === 'invite'
        ? '/api/admin/invites'
        : editing
          ? '/api/admin/' + (isInvitation ? 'invites' : 'team') + '/' + dialog.id
          : '';
  return (
    <div className="staff-directory stack">
      <Panel>
        <div className="row between">
          <h2>Staff members</h2>
          {manager && (
            <Button onClick={() => setDialog('add')}>Add administrator</Button>
          )}
        </div>
        <LoadingRegion
          label="Updating staff members"
          sources={[{ path: '/api/admin/team' }]}
          variant="rows"
        >
          <ul className="staff-rows">
            {team?.map((member) => (
              <li key={member.email} className="staff-row">
                <div>
                  <strong>{member.email}</strong>
                  <p className="muted">
                    {member.owner ? 'Owner' : 'Administrator'} ·{' '}
                    {access(member.pages, member.owner)}
                  </p>
                </div>
                {manager && !member.owner && (
                  <Button
                    className="text-action"
                    aria-label={'Edit access for ' + member.email}
                    onClick={() => setDialog(member)}
                  >
                    Edit access
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </LoadingRegion>
      </Panel>
      {manager && (
        <Panel>
          <div className="row between">
            <h2>Invitations</h2>
            <Button
              className="button button-outline"
              onClick={() => setDialog('invite')}
            >
              Create invitation
            </Button>
          </div>
          <LoadingRegion
            label="Updating invitations"
            sources={[{ path: '/api/admin/invites' }]}
            variant="rows"
          >
            {invites?.invites.length ? (
              <ul className="staff-rows">
                {invites.invites.map((invite) => {
                  const status = invite.redeemed_by
                    ? 'Accepted'
                    : invite.revoked
                      ? 'Revoked'
                      : invite.expires_at <= Date.now()
                        ? 'Expired'
                        : 'Pending';
                  return (
                    <li className="staff-row" key={invite.id}>
                      <div>
                        <strong>{invite.email}</strong>
                        <p className="muted">
                          {status} · {access(invite.pages)}
                        </p>
                      </div>
                      {status === 'Pending' && (
                        <Button
                          className="text-action"
                          aria-label={'Manage invitation for ' + invite.email}
                          onClick={() => setDialog(invite)}
                        >
                          Manage invitation
                        </Button>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="muted">No invitations yet.</p>
            )}
          </LoadingRegion>
        </Panel>
      )}
      {dialog && (
        <Modal title={title} onClose={() => setDialog(null)}>
          <JsonForm
            action={endpoint}
            method={editing ? 'PUT' : 'POST'}
            onSuccess={dialog === 'invite' ? undefined : () => setDialog(null)}
            transform={(form) => ({
              ...(editing ? {} : { email: form.get('email') }),
              pages: form.getAll('pages'),
            })}
          >
            {editing ? (
              <p>{dialog.email}</p>
            ) : (
              <Field label="Email address">
                <Input
                  name="email"
                  type="email"
                  autoComplete="email"
                  required
                  maxLength={254}
                />
              </Field>
            )}
            <PageGrants selected={editing ? dialog.pages : []} />
            <Button type="submit">
              {editing
                ? 'Save page access'
                : dialog === 'invite'
                  ? 'Create invitation'
                  : 'Grant admin access'}
            </Button>
          </JsonForm>
          {editing && (
            <JsonForm
              action={endpoint}
              method="DELETE"
              onSuccess={() => setDialog(null)}
            >
              <Button type="submit" className="button button-danger">
                {isInvitation ? 'Revoke invitation' : 'Remove administrator'}
              </Button>
            </JsonForm>
          )}
        </Modal>
      )}
    </div>
  );
}

export { PageError as ErrorBoundary } from '@/components/page-error.tsx';
