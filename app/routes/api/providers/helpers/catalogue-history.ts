import { database, type Database } from '@db/client.ts';
import { jsonItems } from '@db/json.ts';
import {
  catalogueRunChanges,
  catalogueRuns,
  visaProviders,
  visaSources,
} from '@db/schema.ts';
import type { Env } from '@workers/env.ts';
import {
  and,
  eq,
  exists,
  inArray,
  isNull,
  like,
  lte,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { alias, union } from 'drizzle-orm/sqlite-core';
import { catalogueProviderIds } from './visa-data-providers/index.ts';

type Trigger = typeof catalogueRuns.$inferInsert.trigger;

export async function queueCatalogueImports(
  env: Env,
  only: string | undefined,
  trigger: Trigger,
  now = Date.now(),
) {
  const db = database(env.DB);
  if (only !== undefined && !catalogueProviderIds.includes(only)) return [];
  const prefix = crypto.randomUUID() + '-';
  const eligible = and(
    eq(visaProviders.enabled, 1),
    only === undefined
      ? inArray(visaProviders.id, catalogueProviderIds)
      : eq(visaProviders.id, only),
    isNull(visaProviders.runId),
    trigger === 'scheduled' ? lte(visaProviders.nextImportAt, now) : undefined,
  );
  const results = await db.batch([
    db
      .update(visaProviders)
      .set({
        runId: sql`${prefix} || ${visaProviders.id}`,
        cursor: '{}',
        leaseUntil: 0,
        nextImportAt: sql`${now} + CAST((CASE WHEN ${visaProviders.refreshPeriod} = 'week' THEN 604800000 ELSE 86400000 END) / ${visaProviders.refreshCount} AS INTEGER)`,
        lastError: null,
      })
      .where(eligible)
      .returning({ id: visaProviders.runId }),
    insertCatalogueRun(
      db,
      trigger,
      now,
      'queued',
      like(visaProviders.runId, prefix + '%'),
    ),
  ]);
  return results[0];
}

export function insertCatalogueRun(
  db: Database,
  trigger: Trigger,
  now: number,
  status: 'queued' | 'running',
  condition: SQL | undefined,
) {
  return db.insert(catalogueRuns).select(
    db
      .select({
        id: sql<string>`${visaProviders.runId}`.as('id'),
        provider: visaProviders.id,
        trigger: sql<Trigger>`${trigger}`.as('trigger'),
        status: sql<typeof status>`${status}`.as('status'),
        createdAt: sql<number>`${now}`.as('created_at'),
        startedAt: sql<number | null>`${status === 'running' ? now : null}`.as(
          'started_at',
        ),
        finishedAt: sql<null>`NULL`.as('finished_at'),
        pages: sql<number>`0`.as('pages'),
        retries: sql<number>`0`.as('retries'),
        lastRetry: sql<null>`NULL`.as('last_retry'),
        retryAt: sql<null>`NULL`.as('retry_at'),
        reason: sql<null>`NULL`.as('reason'),
        records: sql<null>`NULL`.as('records'),
        checklistModel: visaProviders.checklistModel,
        checklistItems: sql<number>`0`.as('checklist_items'),
        checklistFailures: sql<number>`0`.as('checklist_failures'),
        checklistIssue: sql<null>`NULL`.as('checklist_issue'),
      })
      .from(visaProviders)
      .where(condition),
  );
}

export function ownsCatalogueLease(
  db: Database,
  provider: string,
  run: string,
  lease: number,
) {
  return exists(
    db
      .select({ id: visaProviders.id })
      .from(visaProviders)
      .where(
        and(
          eq(visaProviders.id, provider),
          eq(visaProviders.runId, run),
          eq(visaProviders.enabled, 1),
          eq(visaProviders.leaseUntil, lease),
        ),
      ),
  );
}

export function recordCatalogueChanges(
  db: Database,
  provider: string,
  run: string,
  lease: number,
) {
  const previous = alias(visaSources, 'previous_source');
  const current = alias(visaSources, 'current_source');
  const guarded = ownsCatalogueLease(db, provider, run, lease);
  const oldRecord = sql`json_set(${previous.payload}, '$.pathway', ${previous.pathwayId}, '$.mapping', ${previous.needsMapping})`;
  const newRecord = sql`json_set(${current.payload}, '$.pathway', ${current.pathwayId}, '$.mapping', ${current.needsMapping})`;
  const oldFields = jsonItems(oldRecord, '$', 'old_field');
  const newFields = jsonItems(newRecord, '$', 'new_field');
  const keys = union(
    db.select({ key: oldFields.key.as('key') }).from(oldFields.source),
    db.select({ key: newFields.key.as('key') }).from(newFields.source),
  ).as('catalogue_fields');
  const fieldPath = sql`'$.' || json_quote(${keys.key})`;
  const changedFields = db
    .select({
      fields: sql<string>`json_group_array(${keys.key} ORDER BY ${keys.key})`.as(
        'fields',
      ),
    })
    .from(keys).where(sql`
    json_type(${oldRecord}, ${fieldPath}) IS NOT json_type(${newRecord}, ${fieldPath})
    OR json_extract(${oldRecord}, ${fieldPath}) IS NOT json_extract(${newRecord}, ${fieldPath})
  `);
  const fields = sql<string[]>`(${changedFields})`;
  const changeRun = sql<string>`${run}`.as('run');
  return [
    db.insert(catalogueRunChanges).select(
      db
        .select({
          run: changeRun,
          externalId: current.externalId,
          kind: sql<
            'added' | 'updated'
          >`CASE WHEN ${previous.externalId} IS NULL THEN 'added' ELSE 'updated' END`.as(
            'kind',
          ),
          pathwayId: current.pathwayId,
          title: sql<string>`json_extract(${current.payload}, '$.title')`.as('title'),
          country: sql<string>`json_extract(${current.payload}, '$.name')`.as(
            'country',
          ),
          fields: sql<
            string[]
          >`CASE WHEN ${previous.externalId} IS NULL THEN '[]' ELSE ${fields} END`.as(
            'fields',
          ),
        })
        .from(current)
        .innerJoin(visaProviders, eq(visaProviders.id, current.provider))
        .leftJoin(
          previous,
          and(
            eq(previous.provider, current.provider),
            eq(previous.run, visaProviders.activeRun),
            eq(previous.externalId, current.externalId),
          ),
        )
        .where(
          and(
            eq(current.provider, provider),
            eq(current.run, run),
            guarded,
            or(
              isNull(previous.externalId),
              sql`(${previous.payload} IS NOT ${current.payload}
                OR ${previous.pathwayId} IS NOT ${current.pathwayId}
                OR ${previous.needsMapping} IS NOT ${current.needsMapping})
                AND json_array_length(${fields}) > 0`,
            ),
          ),
        ),
    ),
    db.insert(catalogueRunChanges).select(
      db
        .select({
          run: changeRun,
          externalId: previous.externalId,
          kind: sql<'removed'>`'removed'`.as('kind'),
          pathwayId: previous.pathwayId,
          title: sql<string>`json_extract(${previous.payload}, '$.title')`.as('title'),
          country: sql<string>`json_extract(${previous.payload}, '$.name')`.as(
            'country',
          ),
          fields: sql<string[]>`'[]'`.as('fields'),
        })
        .from(previous)
        .innerJoin(
          visaProviders,
          and(
            eq(visaProviders.id, previous.provider),
            eq(visaProviders.activeRun, previous.run),
          ),
        )
        .leftJoin(
          current,
          and(
            eq(current.provider, previous.provider),
            eq(current.run, run),
            eq(current.externalId, previous.externalId),
          ),
        )
        .where(
          and(eq(previous.provider, provider), isNull(current.externalId), guarded),
        ),
    ),
  ] as const;
}
