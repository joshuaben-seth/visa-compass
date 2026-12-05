import { type ReactNode } from 'react';

export function DataTable({
  headings,
  rows,
  caption,
}: {
  headings: string[];
  rows: ReactNode[][];
  caption?: string;
}) {
  return (
    <div className="member-table-wrap">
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
          {rows.map((row, i) => (
            <tr key={i}>
              {row.map((cell, j) => (
                <td key={j}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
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
