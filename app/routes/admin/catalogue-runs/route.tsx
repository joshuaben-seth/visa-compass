import { Button, Field, Panel, Select } from '@/components/ui.tsx';
import { formatDate } from '@/lib/format.ts';
import { DataTable } from '@/routes/admin/components/tables.tsx';
import { listCatalogueRuns } from '@/routes/api/providers/functions/index.ts';
import { memberResource } from '@/routes/api/shared/resource.ts';
import { Form, Link, type LoaderFunctionArgs, useLoaderData } from 'react-router';
import {
  catalogueHistoryPath,
  HistoryPagination,
  providerName,
  statusLabels,
  triggerLabels,
  useRefreshActiveRuns,
} from './history.tsx';

export async function loader(args: LoaderFunctionArgs) {
  return memberResource(
    args,
    '/api/admin/providers/runs' + args.url.search,
    listCatalogueRuns,
  );
}

export default function CatalogueRuns() {
  const result = useLoaderData<typeof loader>();
  useRefreshActiveRuns(Boolean(result?.items.some((run) => run.finishedAt === null)));
  if (!result) return null;
  return (
    <Panel className="flow">
      <h1>Catalogue runs</h1>
      <p>Scheduled and manual provider catalogue refreshes.</p>
      <Form method="get" className="action-log-filters">
        <Field label="Provider">
          <Select
            key={result.provider}
            name="provider"
            defaultValue={result.provider}
            options={[
              ['', 'All providers'],
              ...result.providers.map((id): [string, string] => [id, providerName(id)]),
            ]}
          />
        </Field>
        <Button type="submit">Apply filter</Button>
      </Form>
      {result.items.length ? (
        <DataTable
          headings={['Provider', 'Status', 'Requested', 'Trigger', 'Outcome']}
          rows={result.items.map((run) => [
            <Link to={catalogueHistoryPath + '/' + run.id}>
              {providerName(run.provider)}
            </Link>,
            <span className="badge">{statusLabels[run.status]}</span>,
            formatDate(run.createdAt, true),
            triggerLabels[run.trigger],
            run.reason ??
              (run.status === 'retrying' ? run.lastRetry : null) ??
              (run.records === null ? '—' : run.records + ' catalogue records'),
          ])}
        />
      ) : (
        <p>No catalogue runs found.</p>
      )}
      <HistoryPagination page={result.page} hasMore={result.hasMore} />
    </Panel>
  );
}

export { PageError as ErrorBoundary } from '@/components/page-error.tsx';
