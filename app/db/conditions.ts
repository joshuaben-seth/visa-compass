import { and, count, eq, exists, gt, lt, sql, type SQLWrapper } from 'drizzle-orm';
import type { Database } from './client.ts';
import { billingOrders, documents, plans } from './schema.ts';

export function jsonValue<Value>(column: SQLWrapper, path: string) {
  return sql<Value>`json_extract(${column},${path})`;
}
export function hasPaidAccess(
  db: Database,
  userId: string,
  mode: string,
  now = Date.now(),
) {
  return exists(
    db
      .select({ id: billingOrders.id })
      .from(billingOrders)
      .where(
        and(
          eq(billingOrders.userId, userId),
          eq(billingOrders.mode, mode),
          gt(billingOrders.paidUntil, now),
        ),
      ),
  );
}
export function hasPlanRevision(db: Database, planId: string, revision: number) {
  return exists(
    db
      .select({ id: plans.id })
      .from(plans)
      .where(
        and(
          eq(plans.id, planId),
          eq(jsonValue<number>(plans.snapshot, '$.revision'), revision),
        ),
      ),
  );
}
export function hasDocumentCapacity(db: Database, userId: string, maximum = 30) {
  const total = db
    .select({ count: count() })
    .from(documents)
    .where(eq(documents.userId, userId));
  return lt(sql<number>`${total}`, maximum);
}
