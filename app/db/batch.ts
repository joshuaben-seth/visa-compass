import type { BatchItem, BatchResponse } from 'drizzle-orm/batch';
import type { Database } from './client.ts';

/** Execute a nonempty, dynamically assembled batch in one D1 transaction. */
export async function atomicBatch<Query extends BatchItem<'sqlite'>>(
  db: Database,
  queries: Query[],
): Promise<BatchResponse<Query[]>> {
  const [first, ...rest] = queries;
  if (!first) return [];
  return db.batch([first, ...rest]);
}
