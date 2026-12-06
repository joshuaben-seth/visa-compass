import type { ReactNode } from 'react';
import { matchPath, useFetchers, useLocation, useNavigation } from 'react-router';
import { Skeleton, type SkeletonVariant } from './skeleton.tsx';

export interface LoadingSource {
  path: string;
  exact?: boolean;
  operation?: string;
  method?: string;
  values?: Record<string, string>;
}

export function matchesLoadingSource(
  source: LoadingSource,
  action: string | undefined,
  method: string | undefined,
  operation: unknown,
  values: Record<string, unknown> = {},
) {
  if (!action) return false;
  const pathname = new URL(action, 'https://visacompass.app').pathname;
  return (
    Boolean(matchPath({ path: source.path, end: source.exact ?? false }, pathname)) &&
    (!source.method || source.method.toUpperCase() === method?.toUpperCase()) &&
    (!source.operation || source.operation === operation) &&
    (!source.values ||
      Object.entries(source.values).every(([field, value]) => values[field] === value))
  );
}

/** Track only requests that own this region. Unrelated fetchers and background polls stay local. */
export function useRegionPending({
  sources = [],
  navigation = false,
}: {
  sources?: readonly LoadingSource[];
  navigation?: boolean;
} = {}) {
  const fetchers = useFetchers();
  const transition = useNavigation();
  const location = useLocation();
  const requestMatches = (request: (typeof fetchers)[number] | typeof transition) => {
    if (request.state === 'idle') return false;
    const operation =
      request.formData?.get('action') ??
      (request.json && typeof request.json === 'object' && 'action' in request.json
        ? request.json.action
        : undefined);
    const values = request.formData
      ? Object.fromEntries(request.formData)
      : request.json && typeof request.json === 'object'
        ? (request.json as Record<string, unknown>)
        : {};
    return sources.some((source) =>
      matchesLoadingSource(
        source,
        request.formAction,
        request.formMethod,
        operation,
        values,
      ),
    );
  };
  const filtering =
    navigation &&
    transition.state === 'loading' &&
    (!transition.formMethod || transition.formMethod === 'GET') &&
    transition.location?.pathname === location.pathname;
  return Boolean(
    filtering || requestMatches(transition) || fetchers.some(requestMatches),
  );
}

export function LoadingRegion({
  children,
  label,
  variant = 'rows',
  count = 3,
  columns,
  busy = false,
  sources,
  navigation,
  className = '',
  compact = false,
}: {
  children: ReactNode;
  label: string;
  variant?: SkeletonVariant;
  count?: number;
  columns?: number;
  busy?: boolean;
  sources?: readonly LoadingSource[];
  navigation?: boolean;
  className?: string;
  compact?: boolean;
}) {
  const pending = useRegionPending({ sources, navigation });
  const loading = busy || pending;
  return (
    <div className={'loading-region ' + className} aria-busy={loading}>
      {loading && (
        <Skeleton
          label={label}
          variant={variant}
          count={count}
          columns={columns}
          compact={compact}
        />
      )}
      <div className="loading-content" hidden={loading}>
        {children}
      </div>
    </div>
  );
}
