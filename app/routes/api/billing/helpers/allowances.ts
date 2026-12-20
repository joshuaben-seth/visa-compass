import { database, type Database } from '@db/client.ts';
import { accessSettings, plans } from '@db/schema.ts';
import type { Env } from '@workers/env.ts';
import { count, eq, lt, sql } from 'drizzle-orm';

export async function allowances(env: Env) {
  const settings = await database(env.DB)
    .select({
      pathwayLimit: accessSettings.pathwayLimit,
      preparationLimit: accessSettings.preparationLimit,
    })
    .from(accessSettings)
    .where(eq(accessSettings.id, 1))
    .get();
  return settings ?? { pathwayLimit: null, preparationLimit: 1 };
}

export function preparationLimit(db: Database) {
  const limit = db
    .select({ limit: accessSettings.preparationLimit })
    .from(accessSettings)
    .where(eq(accessSettings.id, 1));
  return sql<number>`coalesce((${limit}), 1)`;
}

export function preparationCapacity(db: Database, userId: string) {
  const total = db
    .select({ count: count() })
    .from(plans)
    .where(eq(plans.userId, userId));
  return lt(sql<number>`(${total})`, preparationLimit(db));
}
