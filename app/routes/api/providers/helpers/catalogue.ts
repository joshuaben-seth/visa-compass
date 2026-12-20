import { extractProviderChecklists } from './checklist-agent.ts';
import { providerDefinitions } from '@shared/visa-providers.ts';
import { createCatalogueProvider } from './visa-data-providers/index.ts';
import { CatalogueError } from './visa-data-providers/catalogue-error.ts';
import { catalogueIdentity } from './catalogue-identity.ts';
import { selectCatalogueSource, sourceHasChecklist } from './catalogue-selection.ts';
import { hasPreparationChecklist } from '@shared/preparation.ts';
import {
  insertCatalogueRun,
  ownsCatalogueLease,
  queueCatalogueImports,
  recordCatalogueChanges,
} from './catalogue-history.ts';
import { atomicBatch } from '@db/batch.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import type { Pathway, VisaProvider, VisaRecord } from '@shared/domain.ts';
import { type Env } from '@workers/env.ts';
import { and, asc, desc, eq, exists, lt, notExists, or, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { FeedCursor } from './visa-data-providers/visa-catalogue-provider.ts';

export const providerNames = Object.fromEntries(
  Object.entries(providerDefinitions).map(([id, definition]) => [id, definition.name]),
);

export async function beginImports(
  env: Env,
  only?: string,
  scheduled = false,
  now = Date.now(),
) {
  await queueCatalogueImports(env, only, scheduled ? 'scheduled' : 'manual', now);
  await advanceImports(env);
}

async function advance(
  env: Env,
  p: Pick<
    VisaProvider,
    | 'id'
    | 'run_id'
    | 'cursor'
    | 'ttl_days'
    | 'purposes'
    | 'active_run'
    | 'checklist_model'
  >,
) {
  const runId = p.run_id;
  if (!runId || !p.cursor) return;
  const db = database(env.DB);
  const now = Date.now();
  const until = now + 120000;
  const locked = await db
    .update(schema.visaProviders)
    .set({ leaseUntil: until })
    .where(
      and(
        eq(schema.visaProviders.id, p.id),
        eq(schema.visaProviders.runId, runId),
        eq(schema.visaProviders.cursor, p.cursor),
        eq(schema.visaProviders.enabled, 1),
        lt(schema.visaProviders.leaseUntil, now),
      ),
    )
    .run();
  if (!locked.meta.changes) return;
  const lease = ownsCatalogueLease(db, p.id, runId, until);
  const run = schema.catalogueRuns;
  const currentRun = and(eq(run.id, runId), lease);
  const pageCompleted = sql`${run.pages} + 1`;
  const providerRun = and(
    eq(schema.visaProviders.id, p.id),
    eq(schema.visaProviders.runId, runId),
    eq(schema.visaProviders.leaseUntil, until),
    eq(schema.visaProviders.enabled, 1),
  );
  const history = await db
    .update(run)
    .set({
      status: 'running',
      startedAt: sql`coalesce(${run.startedAt}, ${now})`,
      retryAt: null,
    })
    .where(currentRun)
    .run();
  if (!history.meta.changes) {
    // Resume imports that were already in progress when history was deployed.
    const legacy = await insertCatalogueRun(db, 'legacy', now, 'running', providerRun)
      .onConflictDoNothing()
      .run();
    if (!legacy.meta.changes) return;
  }
  let stagedKey: string | null = null;
  let next: FeedCursor | null = null;

  try {
    const feed = createCatalogueProvider(p.id, env);
    const cursor = JSON.parse(p.cursor) as FeedCursor;
    stagedKey = typeof cursor.staged === 'string' ? cursor.staged : null;
    const offset = typeof cursor.offset === 'number' ? cursor.offset : 0;
    const objectKey = 'visa-catalogue/' + p.id + '/' + runId;
    let records;
    if (stagedKey) {
      const cached = await env.DOCUMENTS.get(stagedKey);
      if (!cached)
        throw new CatalogueError('Staged provider page expired. Start a fresh import.');
      const staged = await cached.json<{
        records: VisaRecord[];
        next: FeedCursor | null;
      }>();
      records = staged.records.slice(offset);
      next = staged.next;
    } else {
      try {
        ({ records, next } = await feed.page(cursor));
      } catch (error) {
        if (error instanceof Error && error.name === 'TimeoutError')
          throw new CatalogueError('The provider request timed out.', true);
        if (error instanceof TypeError)
          throw new CatalogueError('Could not reach the provider.', true);
        if (error instanceof SyntaxError)
          throw new CatalogueError('The provider response was not valid JSON.');
        throw error;
      }
    }
    if (records.length > 12) {
      const key = stagedKey || objectKey + '-' + crypto.randomUUID();
      if (!stagedKey) await env.DOCUMENTS.put(key, JSON.stringify({ records, next }));
      next = { staged: key, offset: offset + 12 };
      records = records.slice(0, 12);
    }
    const aliases = new Map(
      (
        await database(env.DB)
          .select({
            external_id: schema.visaAliases.externalId,
            pathway_id: schema.visaAliases.pathwayId,
          })
          .from(schema.visaAliases)
          .where(eq(schema.visaAliases.provider, p.id))
          .all()
      ).map((r) => [r.external_id, r.pathway_id]),
    );
    const known = await database(env.DB)
      .select({
        id: schema.pathways.id,
        country_code: schema.pathways.countryCode,
        title: schema.pathways.title,
        category: schema.pathways.category,
        source: schema.pathways.source,
        imported: schema.pathways.imported,
      })
      .from(schema.pathways)
      .where(
        or(
          eq(schema.pathways.imported, 0),
          exists(
            database(env.DB)
              .select({ id: schema.visaSources.pathwayId })
              .from(schema.visaSources)
              .where(
                and(
                  eq(schema.visaSources.pathwayId, schema.pathways.id),
                  eq(schema.visaSources.needsMapping, 0),
                ),
              ),
          ),
        ),
      )
      .all();
    const sourceRecords = await database(env.DB)
      .select({
        provider: schema.visaSources.provider,
        externalId: schema.visaSources.externalId,
        pathwayId: schema.visaSources.pathwayId,
        payload: schema.visaSources.payload,
      })
      .from(schema.visaSources)
      .innerJoin(
        schema.visaProviders,
        and(
          eq(schema.visaSources.provider, schema.visaProviders.id),
          or(
            eq(schema.visaSources.run, schema.visaProviders.activeRun),
            eq(schema.visaSources.run, schema.visaProviders.runId),
          ),
        ),
      )
      .where(eq(schema.visaSources.needsMapping, 0))
      .all();
    const previous = new Map<string, string>();
    for (const source of sourceRecords) {
      const record = JSON.parse(source.payload) as VisaRecord;
      known.push({
        id: source.pathwayId,
        country_code: record.country,
        category: record.category,
        source: record.source,
        title: record.title,
        imported: 1,
      });
      if (source.provider === p.id) previous.set(source.externalId, source.pathwayId);
    }
    const batch: BatchItem<'sqlite'>[] = [];
    const day = new Date().toISOString();
    const extracted = await extractProviderChecklists(
      env,
      p,
      records.filter((record) => p.purposes.includes(record.category)),
    );
    const checklistItems = extracted.reduce(
      (total, entry) => total + (entry.cache?.items.length ?? 0),
      0,
    );
    const checklistFailures = extracted.filter((entry) => entry.issue).length;
    const checklistIssue = extracted.find((entry) => entry.issue)?.issue;
    const progress = {
      pages: pageCompleted,
      checklistItems: sql`${run.checklistItems} + ${checklistItems}`,
      checklistFailures: sql`${run.checklistFailures} + ${checklistFailures}`,
      checklistIssue: sql`coalesce(${checklistIssue ?? null}, ${run.checklistIssue})`,
    };
    for (const { record: r, cache } of extracted) {
      const { id: path, ambiguous } = await catalogueIdentity(
        r,
        aliases,
        known,
        previous.get(r.external),
      );
      if (!ambiguous && !known.some((p) => p.id === path))
        known.push({
          id: path,
          country_code: r.country,
          category: r.category,
          title: r.title,
          source: r.source,
          imported: 1,
        });
      const expiry = Math.min(
        Date.now() + 86400000 * p.ttl_days,
        r.validUntil ? Date.parse(r.validUntil) : Infinity,
      );
      if (!Number.isFinite(expiry))
        throw new CatalogueError('Invalid source expiry date.');
      batch.push(
        database(env.DB)
          .insert(schema.pathways)
          .values({
            id: path,
            country: r.name,
            countryCode: r.country,
            title: r.title,
            category: r.category,
            summary: r.summary,
            eligibility: r.eligibility,
            requirements: JSON.stringify(r.requirements),
            source: r.source,
            fees: r.fees,
            timing: r.timing,
            published: 1,
            reviewedOn: day.slice(0, 10),
            imported: 1,
          })
          .onConflictDoNothing(),
        database(env.DB)
          .insert(schema.visaSources)
          .values({
            provider: p.id,
            run: runId,
            externalId: r.external,
            pathwayId: path,
            payload: JSON.stringify(r),
            checklist: cache,
            expires: new Date(expiry).toISOString(),
            needsMapping: Number(ambiguous),
          })
          .onConflictDoUpdate({
            target: [
              schema.visaSources.provider,
              schema.visaSources.run,
              schema.visaSources.externalId,
            ],
            set: {
              pathwayId: sql`excluded.pathway_id`,
              payload: sql`excluded.payload`,
              checklist: sql`excluded.checklist`,
              expires: sql`excluded.expires`,
              needsMapping: sql`excluded.needs_mapping`,
            },
          }),
      );
      if (batch.length >= 80) await atomicBatch(database(env.DB), batch.splice(0));
    }
    if (batch.length) await atomicBatch(database(env.DB), batch);
    if (next) {
      if (JSON.stringify(next) === p.cursor)
        throw new CatalogueError('Provider repeated a catalogue page.');
      await db.batch([
        db.update(run).set(progress).where(currentRun),
        db
          .update(schema.visaProviders)
          .set({ cursor: JSON.stringify(next), leaseUntil: 0, lastError: null })
          .where(providerRun),
      ]);
    } else {
      const signatures = database(env.DB)
        .select({
          pathwayId: schema.currentVisaSources.pathwayId,
          signature:
            sql<string>`group_concat(${schema.currentVisaSources.payload},char(10) ORDER BY ${schema.currentVisaSources.provider},${schema.currentVisaSources.externalId})`.as(
              'signature',
            ),
        })
        .from(schema.currentVisaSources)
        .groupBy(schema.currentVisaSources.pathwayId)
        .as('source_versions');
      await db.batch([
        ...recordCatalogueChanges(db, p.id, runId, until),
        db
          .update(run)
          .set({
            status: 'succeeded',
            ...progress,
            finishedAt: Date.now(),
            records: db.$count(
              schema.visaSources,
              and(
                eq(schema.visaSources.provider, p.id),
                eq(schema.visaSources.run, runId),
              ),
            ),
          })
          .where(currentRun),
        db
          .update(schema.visaProviders)
          .set({
            activeRun: schema.visaProviders.runId,
            runId: null,
            cursor: null,
            checkedAt: day,
            leaseUntil: 0,
            lastError: null,
          })
          .where(providerRun),
        database(env.DB)
          .update(schema.pathways)
          .set({
            revision: sql`${schema.pathways.revision}+1`,
            importVersion: sql`${signatures.signature}`,
            // Keep staff-controlled drafts and archived pathways in their current state.
            published: sql`CASE WHEN ${schema.pathways.archived} = 0 AND (${schema.pathways.editorOverride} = 0 OR ${schema.pathways.publicationReview} IS NOT NULL) THEN 1 ELSE ${schema.pathways.published} END`,
            editorOverride: sql`CASE WHEN ${schema.pathways.publicationReview} IS NOT NULL THEN 0 ELSE ${schema.pathways.editorOverride} END`,
            publicationReview: null,
          })
          .from(signatures)
          .where(
            and(
              eq(schema.pathways.imported, 1),
              eq(schema.pathways.id, signatures.pathwayId),
              sql`${schema.pathways.importVersion} IS NOT ${signatures.signature}`,
            ),
          ),
        database(env.DB)
          .update(schema.directoryVersion)
          .set({ token: sql`lower(hex(randomblob(16)))` }),
        database(env.DB)
          .delete(schema.visaSources)
          .where(
            and(
              eq(schema.visaSources.provider, p.id),
              notExists(
                database(env.DB)
                  .select({ id: schema.visaProviders.id })
                  .from(schema.visaProviders)
                  .where(
                    and(
                      eq(schema.visaProviders.id, p.id),
                      or(
                        eq(schema.visaProviders.activeRun, schema.visaSources.run),
                        eq(schema.visaProviders.runId, schema.visaSources.run),
                      ),
                    ),
                  ),
              ),
            ),
          ),
      ]);
    }
  } catch (error) {
    const knownError = error instanceof CatalogueError ? error : null;
    const reason =
      knownError?.message ??
      (error instanceof Error && error.name === 'ZodError'
        ? 'Provider data did not match the expected catalogue format.'
        : 'The catalogue import could not complete because of an internal error.');
    if (!knownError && !(error instanceof Error && error.name === 'ZodError'))
      console.error('Catalogue import failed', { provider: p.id, runId });

    if (knownError?.retryable) {
      const retryAt = Date.now() + 60000;
      await db.batch([
        db
          .update(run)
          .set({
            status: 'retrying',
            retries: sql`${run.retries} + 1`,
            lastRetry: reason,
            retryAt,
          })
          .where(currentRun),
        db
          .update(schema.visaProviders)
          .set({
            lastError: reason + ' The next scheduled run will retry.',
            leaseUntil: retryAt,
          })
          .where(providerRun),
      ]);
      return;
    }
    await db.batch([
      db
        .update(run)
        .set({ status: 'failed', reason, finishedAt: Date.now() })
        .where(currentRun),
      db
        .update(schema.visaProviders)
        .set({ lastError: reason, runId: null, cursor: null, leaseUntil: 0 })
        .where(providerRun),
    ]);
  }
  if (stagedKey && next?.staged !== stagedKey) {
    await env.DOCUMENTS.delete(stagedKey).catch(() => {
      console.error('Could not delete staged catalogue page', {
        provider: p.id,
        runId,
      });
    });
  }
}

export async function advanceImports(env: Env) {
  for (const p of await database(env.DB)
    .select({
      id: schema.visaProviders.id,
      enabled: schema.visaProviders.enabled,
      ttl_days: schema.visaProviders.ttlDays,
      purposes: schema.visaProviders.purposes,
      active_run: schema.visaProviders.activeRun,
      checklist_model: schema.visaProviders.checklistModel,
      checked_at: schema.visaProviders.checkedAt,
      last_error: schema.visaProviders.lastError,
      run_id: schema.visaProviders.runId,
      cursor: schema.visaProviders.cursor,
      lease_until: schema.visaProviders.leaseUntil,
    })
    .from(schema.visaProviders)
    .where(
      and(
        eq(schema.visaProviders.enabled, 1),
        sql`${schema.visaProviders.runId} IS NOT NULL`,
        lt(schema.visaProviders.leaseUntil, Date.now()),
      ),
    )
    .all())
    await advance(env, p);
}

export async function enrichPathway(
  env: Env,
  pathway: Pathway,
  applicant: { passport?: unknown; residence?: unknown } = {},
) {
  const records = await database(env.DB)
    .select({
      provider: schema.currentVisaSources.provider,
      run: schema.currentVisaSources.run,
      payload: schema.currentVisaSources.payload,
      expires: schema.currentVisaSources.expires,
      enabled: schema.currentVisaSources.enabled,
      checked_at: schema.currentVisaSources.checkedAt,
    })
    .from(schema.currentVisaSources)
    .where(eq(schema.currentVisaSources.pathwayId, pathway.id))
    .orderBy(
      desc(schema.currentVisaSources.enabled),
      asc(schema.currentVisaSources.provider),
      asc(schema.currentVisaSources.externalId),
    )
    .all();
  const variants = records.map((s) => ({
    ...(JSON.parse(s.payload) as VisaRecord),
    provider: s.provider,
    version: s.run,
    checked: s.checked_at,
    expires: s.expires,
    active: !!s.enabled,
  }));
  let checklistAvailable = hasPreparationChecklist({
    requirements: pathway.requirements,
  });
  if (pathway.imported && !pathway.editor_override) {
    const selected = selectCatalogueSource(variants, applicant);
    const r =
      selected ??
      selectCatalogueSource(
        variants.map((variant) => ({ ...variant, active: true })),
        applicant,
      );
    checklistAvailable = r
      ? sourceHasChecklist(r)
      : !variants.length && checklistAvailable;
    const checklistSources = variants.filter(
      (variant) => variant.active && sourceHasChecklist(variant),
    );
    const passportSources = checklistSources.length ? checklistSources : r ? [r] : [];
    if (r) {
      Object.assign(pathway, {
        title: r.title,
        summary: r.summary,
        source: r.source,
        sourceVersion: r.version,
        rules: r.rules,
        feeLines: r.feeLines,
        residences: r.residences,
        eligibility: r.eligibility,
        timing: r.timing,
        fees: r.fees,
        facts: r.facts,
        reviewed_on: (r.checked ?? '').slice(0, 10),
        requirements: r.requirements,
        passport_countries: passportSources.some((variant) => !variant.passports.length)
          ? []
          : [...new Set(passportSources.flatMap((variant) => variant.passports))],
      });
    }
  }
  return {
    ...pathway,
    checklistAvailable,
    informationOnly: Boolean(
      pathway.imported && !checklistAvailable && !variants.some((v) => v.active),
    ),
    variants: variants.map(
      ({ provider, checked, expires, retail, variant, passports }) => ({
        provider,
        checked,
        expires,
        retail,
        variant,
        passports,
      }),
    ),
  };
}
