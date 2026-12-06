import { Panel } from '@/components/ui.tsx';
import { formatDate } from '@/lib/format.ts';
import { DataTable } from '@/routes/admin/components/tables.tsx';
import { getCatalogueRun } from '@/routes/api/providers/functions/index.ts';
import { memberResource } from '@/routes/api/shared/resource.ts';
import { Link, useLoaderData } from 'react-router';
import {
  catalogueHistoryPath,
  HistoryPagination,
  providerName,
  statusLabels,
  triggerLabels,
  useRefreshActiveRuns,
} from '@/routes/admin/catalogue-runs/history.tsx';
import type { Route } from './+types/route';

const changeLabels = { added: 'Added', updated: 'Updated', removed: 'Removed' };
const fieldLabels: Record<string, string> = {
  external: 'Provider reference',
  feeLines: 'Fee breakdown',
  retail: 'retail price',
  timing: 'processing time',
  validUntil: 'Valid until',
};

export async function loader(args: Route.LoaderArgs) {
  const path = '/api/admin/providers/runs/' + encodeURIComponent(args.params.runId);
  return memberResource(args, path + args.url.search, getCatalogueRun);
}

export default function CatalogueRun() {
  const result = useLoaderData<typeof loader>();
  useRefreshActiveRuns(result?.run.finishedAt === null);
  if (!result) return null;
  const { run, items, totals } = result;
  const total = (kind: keyof typeof changeLabels) =>
    totals.find((entry) => entry.kind === kind)?.total ?? 0;
  return (
    <div className="stack">
      <Panel className="flow">
        <div className="row">
          <Link className="button button-outline" to={catalogueHistoryPath}>
            All catalogue runs
          </Link>
        </div>
        <h1>{providerName(run.provider)} catalogue run</h1>
        <dl className="member-summary">
          <div>
            <dt>Status</dt>
            <dd>
              <span className="badge">{statusLabels[run.status]}</span>
            </dd>
          </div>
          <div>
            <dt>Trigger</dt>
            <dd>{triggerLabels[run.trigger]}</dd>
          </div>
          <div>
            <dt>Requested</dt>
            <dd>{formatDate(run.createdAt, true)}</dd>
          </div>
          <div>
            <dt>Started</dt>
            <dd>{formatDate(run.startedAt, true) || '—'}</dd>
          </div>
          <div>
            <dt>Finished</dt>
            <dd>{formatDate(run.finishedAt, true) || '—'}</dd>
          </div>
          <div>
            <dt>Progress</dt>
            <dd>
              {run.pages} {run.pages === 1 ? 'batch' : 'batches'} processed ·{' '}
              {run.retries} {run.retries === 1 ? 'retry' : 'retries'}
            </dd>
          </div>
        </dl>
        {run.reason && (
          <p className={run.status === 'failed' ? 'error' : 'notice'}>{run.reason}</p>
        )}
        {run.checklistModel && (
          <p>
            Checklist agent · {run.checklistModel} · {run.checklistItems} extracted{' '}
            {run.checklistItems === 1 ? 'item' : 'items'} · {run.checklistFailures}{' '}
            {run.checklistFailures === 1 ? 'record' : 'records'} with extraction errors
          </p>
        )}
        {run.checklistIssue && <p className="notice">{run.checklistIssue}</p>}
        {run.lastRetry && <p>Last retry reason · {run.lastRetry}</p>}
        {run.retryAt && <p>Eligible for retry from {formatDate(run.retryAt, true)}.</p>}
      </Panel>
      <Panel className="flow">
        <h2>Catalogue changes</h2>
        {run.status === 'succeeded' ? (
          <>
            <p>
              {run.records} catalogue records · {total('added')} added ·{' '}
              {total('updated')} updated · {total('removed')} removed
            </p>
            {items.length ? (
              <DataTable
                headings={[
                  'Change',
                  'Catalogue item',
                  'Country',
                  'Provider reference',
                  'Fields changed',
                ]}
                rows={items.map((item) => [
                  changeLabels[item.kind],
                  item.title,
                  item.country,
                  item.externalId,
                  item.fields
                    .map(
                      (field) =>
                        fieldLabels[field] ??
                        field.replace(/[A-Z]/g, ' $&').toLowerCase(),
                    )
                    .join(', ') || '—',
                ])}
              />
            ) : (
              <p>
                {totals.length
                  ? 'No changes on this page.'
                  : 'No catalogue entries changed.'}
              </p>
            )}
            <HistoryPagination page={result.page} hasMore={result.hasMore} />
          </>
        ) : (
          <p>
            {run.finishedAt
              ? 'This run did not activate any catalogue changes.'
              : 'Changes will appear here after the refresh succeeds.'}
          </p>
        )}
      </Panel>
    </div>
  );
}

export { PageError as ErrorBoundary } from '@/components/page-error.tsx';
