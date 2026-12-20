import type { Database } from '@db/client.ts';
import { jsonItems } from '@db/json.ts';
import { pathways } from '@db/schema.ts';
import { inArray, sql } from 'drizzle-orm';

export function selectedPathways(db: Database, ids: string[]) {
  const items = jsonItems(sql`${JSON.stringify(ids)}`, '$', 'selected_pathways');
  return inArray(pathways.id, db.select({ id: items.value }).from(items.source));
}
