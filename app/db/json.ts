import { and, eq, exists, sql, type SQLWrapper } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import type { Database } from './client.ts';
import { jsonValue } from './conditions.ts';
import { plans } from './schema.ts';

/** SQLite's JSON table function is a virtual result set, not a persisted entity. */
export function jsonItems(value: SQLWrapper, path: string, aliasName = 'item') {
  return {
    source: sql`json_each(${value},${path}) AS ${sql.identifier(aliasName)}`,
    key: sql<string>`${sql.identifier(aliasName)}.${sql.identifier('key')}`,
    value: sql<unknown>`${sql.identifier(aliasName)}.${sql.identifier('value')}`,
  };
}
export function hasChecklistItem(db: Database, planId: string, itemId: string) {
  const plan = alias(plans, 'checklistPlan');
  const items = jsonItems(plan.snapshot, '$.requirements');
  return exists(
    db
      .select({ id: plan.id })
      .from(plan)
      .innerJoin(items.source, sql`true`)
      .where(
        and(eq(plan.id, planId), eq(jsonValue<string>(items.value, '$.id'), itemId)),
      ),
  );
}
