import { providerDefinitions } from '@shared/visa-providers.ts';
import { useEffect } from 'react';
import { Link, useRevalidator, useSearchParams } from 'react-router';

export const catalogueHistoryPath = '/admin/catalogue-runs';

export const statusLabels = {
  queued: 'Queued',
  running: 'In progress',
  retrying: 'Awaiting retry',
  succeeded: 'Succeeded',
  failed: 'Failed',
  cancelled: 'Cancelled',
};

export const triggerLabels = {
  manual: 'Manual refresh',
  scheduled: 'Scheduled',
  settings: 'Provider settings',
  mapping: 'Pathway mapping',
  legacy: 'Previously started',
};

export function useRefreshActiveRuns(active: boolean) {
  const { revalidate } = useRevalidator();
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void revalidate();
    }, 10000);
    return () => window.clearInterval(timer);
  }, [active, revalidate]);
}

export function providerName(id: string) {
  return providerDefinitions[id]?.name ?? id;
}

export function HistoryPagination({
  page,
  hasMore,
}: {
  page: number;
  hasMore: boolean;
}) {
  const [params] = useSearchParams();
  const href = (destination: number) => {
    const query = new URLSearchParams(params);
    query.set('page', String(destination));
    return '?' + query;
  };
  if (page === 1 && !hasMore) return null;
  return (
    <nav className="row" aria-label="History pages">
      {page > 1 && (
        <Link className="button button-outline" to={href(page - 1)}>
          Previous page
        </Link>
      )}
      {hasMore && (
        <Link className="button button-outline" to={href(page + 1)}>
          Next page
        </Link>
      )}
    </nav>
  );
}
