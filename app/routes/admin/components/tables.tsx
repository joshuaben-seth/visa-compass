import { useRegionPending, type LoadingSource } from '@/components/loading-region.tsx';
import { SkeletonTableRows } from '@/components/skeleton.tsx';
import { type ReactNode } from 'react';

export function DataTable({
  headings,
  rows,
  caption,
  loadingSources,
}: {
  headings: string[];
  rows: ReactNode[][];
  caption?: string;
  loadingSources?: readonly LoadingSource[];
}) {
  const busy = useRegionPending({ navigation: true, sources: loadingSources });
  return (
    <div className="member-table-wrap" aria-busy={busy}>
      <table className="member-table">
        {caption && <caption>{caption}</caption>}
        <thead>
          <tr>
            {headings.map((h) => (
              <th key={h} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {busy ? (
            <SkeletonTableRows columns={headings.length} count={rows.length || 4} />
          ) : (
            rows.map((row, i) => (
              <tr key={i}>
                {row.map((cell, j) => (
                  <td key={j}>{cell}</td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
      {busy && (
        <span className="sk-label" role="status">
          Loading table rows
        </span>
      )}
    </div>
  );
}

export function Records({ records }: { records: Record<string, any>[] }) {
  if (!records?.length) return <p>No records on this page.</p>;
  const keys = Object.keys(records[0]).filter((key) =>
    records.every((r) => r[key] === null || typeof r[key] !== 'object'),
  );
  return (
    <DataTable
      headings={keys.map((k) => k.replaceAll('_', ' '))}
      rows={records.map((r) => keys.map((k) => String(r[k] ?? '')))}
    />
  );
}
