import { PendingForm as Form } from '@/components/ui.tsx';
import { CountryPicker } from '@/components/countries.ts';
import { Button, Field, Input, Panel, Select } from '@/components/ui.tsx';
import { formatDate } from '@/lib/format.ts';
import { DataTable } from '@/routes/admin/components/tables.tsx';
import { memberResource } from '@/routes/api/shared/resource.ts';
import { listUsers } from '@/routes/api/users/functions/index.ts';
import {
  type LoaderFunctionArgs,
  Link,
  useLoaderData,
  useSearchParams,
} from 'react-router';

export async function loader(args: LoaderFunctionArgs) {
  const query = new URL(args.request.url).search;
  return memberResource(args, '/api/admin/users' + query, listUsers);
}

export default function Users() {
  const result = useLoaderData<typeof loader>();
  const [params] = useSearchParams();
  if (!result) return null;
  return (
    <Panel className="flow">
      <h1>Registered users</h1>
      <Form method="get" className="member-filters">
        <Field label="Name, email or account ID">
          <Input
            name="q"
            type="search"
            defaultValue={params.get('q') || ''}
            maxLength={254}
          />
        </Field>
        <Field label="Passport country">
          <CountryPicker
            name="passport"
            defaultValue={params.get('passport') || ''}
            placeholder="All passports"
          />
        </Field>
        <Field label="Role">
          <Select
            name="role"
            defaultValue={params.get('role') || ''}
            options={['', 'Member', 'Staff', 'Owner'].map((v) => [v, v || 'All roles'])}
          />
        </Field>
        <Field label="Subscription">
          <Select
            name="subscription"
            defaultValue={params.get('subscription') || ''}
            options={['', 'Paid', 'Free'].map((v) => [v, v || 'All subscriptions'])}
          />
        </Field>
        <Field label="Applications">
          <Select
            name="applications"
            defaultValue={params.get('applications') || ''}
            options={[
              ['', 'All'],
              ['Started', 'Started'],
              ['None', 'None'],
            ]}
          />
        </Field>
        <div className="row">
          <Button type="submit">Search</Button>
          {params.size > 0 && <Link to="/admin/users">Clear</Link>}
        </div>
      </Form>
      <DataTable
        headings={['User', 'Role', 'Subscription', 'Applications', 'Registered']}
        rows={result.users.map((u) => [
          <>
            <Link className="source" to={'/admin/users/' + u.id}>
              {u.name || u.email}
            </Link>
            {u.email && u.email !== u.name && <small>{u.email}</small>}
          </>,
          u.role,
          u.paid ? 'Paid' : 'Free',
          u.applications,
          formatDate(u.created_at, true),
        ])}
      />
      <nav className="row" aria-label="User pages">
        {result.page > 1 && (
          <Link
            className="button button-outline"
            to={
              '?' +
              new URLSearchParams({
                ...Object.fromEntries(params),
                page: String(result.page - 1),
              })
            }
          >
            Previous
          </Link>
        )}
        {result.more && (
          <Link
            className="button button-outline"
            to={
              '?' +
              new URLSearchParams({
                ...Object.fromEntries(params),
                page: String(result.page + 1),
              })
            }
          >
            Next
          </Link>
        )}
      </nav>
    </Panel>
  );
}

export { PageError as ErrorBoundary } from '@/components/page-error.tsx';
