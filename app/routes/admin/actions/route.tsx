import { PendingForm as Form } from '@/components/ui.tsx';
import { Button, Field, Panel, Select } from '@/components/ui.tsx';
import { formatDate } from '@/lib/format.ts';
import { DataTable } from '@/routes/admin/components/tables.tsx';
import {
  listActionAdministrators,
  listAdministratorActions,
} from '@/routes/api/actions/functions/index.ts';
import { memberResource } from '@/routes/api/shared/resource.ts';
import { staffPages } from '@shared/staff-pages.ts';
import {
  type LoaderFunctionArgs,
  Link,
  useLoaderData,
  useSearchParams,
} from 'react-router';

export async function loader(args: LoaderFunctionArgs) {
  const [log, actors] = await Promise.all([
    memberResource(
      args,
      '/api/admin/actions' + new URL(args.request.url).search,
      listAdministratorActions,
    ),
    memberResource(args, '/api/admin/actions/administrators', listActionAdministrators),
  ]);
  return { log, actors };
}

export default function ActionLog() {
  const { log, actors } = useLoaderData<typeof loader>();
  const [params] = useSearchParams();
  if (!log) return null;
  const page = (key: string, cursor: number) => {
    const next = new URLSearchParams(params);
    next.delete('older');
    next.delete('newer');
    next.set(key, String(cursor));
    return '?' + next;
  };
  return (
    <Panel className="flow">
      <h1>Admin action log</h1>
      <Form method="get" className="action-log-filters">
        <Field label="Module">
          <Select
            name="module"
            defaultValue={params.get('module') || ''}
            options={[['', 'All modules'], ...staffPages]}
          />
        </Field>
        <Field label="Administrator">
          <Select
            name="actor"
            defaultValue={params.get('actor') || ''}
            searchable
            options={[
              ['', 'All administrators'],
              ...(actors || []).map((a): [string, string] => [
                a.actor_id,
                a.actor_email,
              ]),
            ]}
          />
        </Field>
        <Button type="submit">Apply filters</Button>
      </Form>
      <DataTable
        headings={['Time', 'Administrator', 'Module', 'Action and target', 'Outcome']}
        rows={log.items.map((item) => [
          formatDate(item.created_at, true),
          item.actor_email,
          staffPages.find(([key]) => key === item.module)?.[1] ?? item.module,
          <>
            {item.action}
            {item.target && <small>{item.target}</small>}
          </>,
          item.status === null
            ? 'Unconfirmed'
            : item.status < 400
              ? 'Completed'
              : item.status === 403
                ? 'Denied'
                : 'Failed',
        ])}
      />
      <nav className="row">
        {log.newer && (
          <Link className="button button-outline" to={page('newer', log.newer)}>
            Newer
          </Link>
        )}
        {log.older && (
          <Link className="button button-outline" to={page('older', log.older)}>
            Older
          </Link>
        )}
      </nav>
    </Panel>
  );
}

export { PageError as ErrorBoundary } from '@/components/page-error.tsx';
