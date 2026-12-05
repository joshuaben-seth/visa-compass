import { providerDefinitions } from '@shared/visa-providers.ts';
import {
  catalogueProviderIds,
  createCatalogueProvider,
} from './visa-data-providers/index.ts';
import { atomicBatch } from '@db/batch.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import type {
  Pathway,
  PathwayRecord,
  VisaProvider,
  VisaRecord,
} from '@shared/domain.ts';
import { type Env } from '@workers/env.ts';
import { and, asc, desc, eq, inArray, lte, lt, notExists, or, sql } from 'drizzle-orm';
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
  await database(env.DB)
    .update(schema.visaProviders)
    .set({
      runId: sql`lower(hex(randomblob(16)))`,
      cursor: '{}',
      leaseUntil: 0,
      nextImportAt: sql`${now} + CAST((CASE WHEN ${schema.visaProviders.refreshPeriod} = 'week' THEN 604800000 ELSE 86400000 END) / ${schema.visaProviders.refreshCount} AS INTEGER)`,
      lastError: null,
    })
    .where(
      and(
        eq(schema.visaProviders.enabled, 1),
        inArray(schema.visaProviders.id, catalogueProviderIds),
        sql`${schema.visaProviders.runId} IS NULL`,
        scheduled ? lte(schema.visaProviders.nextImportAt, now) : undefined,
        sql`(${only ?? null} IS NULL OR ${schema.visaProviders.id}=${only ?? null})`,
      ),
    )
    .run();
  await advanceImports(env);
}

async function canonical(
  record: VisaRecord,
  aliases: Map<string, string>,
  known: Pick<
    PathwayRecord,
    'id' | 'country_code' | 'category' | 'source' | 'title' | 'imported'
  >[],
) {
  const mapped = aliases.get(record.external);
  if (mapped) return { id: mapped, ambiguous: false };
  const slug = (s: string) =>
    s
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
  const exact = known.filter(
    (p) =>
      p.country_code === record.country &&
      p.category === record.category &&
      ((record.source &&
        record.source === p.source &&
        slug(p.title) === slug(record.title)) ||
        (!p.imported && slug(p.title) === slug(record.title))),
  );
  if (exact.length === 1) return { id: exact[0].id, ambiguous: false };
  const bytes = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(
      [record.country, record.category, slug(record.identity) || record.identity].join(
        '|',
      ),
    ),
  );
  const id =
    'visa-' +
    record.country.toLowerCase() +
    '-' +
    Array.from(new Uint8Array(bytes).slice(0, 12), (n) =>
      n.toString(16).padStart(2, '0'),
    ).join('');
  const ambiguous = known.some(
    (p) =>
      p.id !== id &&
      p.country_code === record.country &&
      p.category === record.category &&
      slug(p.title) === slug(record.title),
  );
  return { id, ambiguous };
}

async function advance(
  env: Env,
  p: Pick<VisaProvider, 'id' | 'run_id' | 'cursor' | 'ttl_days' | 'purposes'>,
) {
  const runId = p.run_id;
  if (!runId || !p.cursor) return;
  const until = Date.now() + 120000;
  const locked = await database(env.DB)
    .update(schema.visaProviders)
    .set({ leaseUntil: until })
    .where(
      and(
        eq(schema.visaProviders.id, p.id),
        eq(schema.visaProviders.runId, runId),
        eq(schema.visaProviders.enabled, 1),
        lt(schema.visaProviders.leaseUntil, Date.now()),
      ),
    )
    .run();
  if (!locked.meta.changes) return;
  try {
    const feed = createCatalogueProvider(p.id, env);
    const cursor = JSON.parse(p.cursor) as FeedCursor;
    const stagedKey = typeof cursor.staged === 'string' ? cursor.staged : null;
    const offset = typeof cursor.offset === 'number' ? cursor.offset : 0;
    const objectKey = 'visa-catalogue/' + p.id + '/' + runId;
    let records;
    let next: FeedCursor | null;
    if (stagedKey) {
      const cached = await env.DOCUMENTS.get(stagedKey);
      if (!cached)
        throw new Error('Staged provider page expired. Start a fresh import.');
      const staged = await cached.json<{
        records: VisaRecord[];
        next: FeedCursor | null;
      }>();
      records = staged.records.slice(offset);
      next = staged.next;
    } else ({ records, next } = await feed.page(cursor));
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
      .all();
    const batch: BatchItem<'sqlite'>[] = [];
    const day = new Date().toISOString();
    for (const r of records) {
      if (!p.purposes.includes(r.category)) continue;
      const { id: path, ambiguous } = await canonical(r, aliases, known);
      if (!known.some((p) => p.id === path))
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
      if (!Number.isFinite(expiry)) throw new Error('Invalid source expiry date');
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
            published: p.id === 'nomadterminal' ? 0 : 1,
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
        throw new Error('Provider repeated a catalogue page');
      await database(env.DB)
        .update(schema.visaProviders)
        .set({ cursor: JSON.stringify(next), leaseUntil: 0 })
        .where(
          and(
            eq(schema.visaProviders.runId, runId),
            eq(schema.visaProviders.leaseUntil, until),
          ),
        )
        .run();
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
      await database(env.DB).batch([
        database(env.DB)
          .update(schema.visaProviders)
          .set({
            activeRun: schema.visaProviders.runId,
            runId: null,
            cursor: null,
            checkedAt: day,
            leaseUntil: 0,
            lastError: null,
          })
          .where(
            and(
              eq(schema.visaProviders.runId, runId),
              eq(schema.visaProviders.enabled, 1),
              eq(schema.visaProviders.leaseUntil, until),
            ),
          ),
        database(env.DB)
          .update(schema.pathways)
          .set({
            revision: sql`${schema.pathways.revision}+1`,
            importVersion: sql`${signatures.signature}`,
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
    if (stagedKey && next?.staged !== stagedKey) await env.DOCUMENTS.delete(stagedKey);
  } catch (e) {
    if (e.retryable || e.name === 'TimeoutError' || e instanceof TypeError) {
      await database(env.DB)
        .update(schema.visaProviders)
        .set({
          lastError: 'Provider request delayed. The next scheduled run will retry.',
          leaseUntil: Date.now() + 60000,
        })
        .where(
          and(
            eq(schema.visaProviders.id, p.id),
            eq(schema.visaProviders.runId, runId),
            eq(schema.visaProviders.leaseUntil, until),
          ),
        )
        .run();
      return;
    }
    await database(env.DB)
      .update(schema.visaProviders)
      .set({
        lastError: String(e.message).slice(0, 180),
        runId: null,
        cursor: null,
        leaseUntil: 0,
      })
      .where(
        and(
          eq(schema.visaProviders.id, p.id),
          eq(schema.visaProviders.runId, runId),
          eq(schema.visaProviders.leaseUntil, until),
        ),
      )
      .run();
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
  if (pathway.imported && !pathway.editor_override && variants.length) {
    const current = variants.some((v) => v.active)
      ? variants.filter((v) => v.active)
      : variants;
    const suitable = current.filter(
      (v) =>
        (!applicant.passport ||
          !v.passports.length ||
          v.passports.includes(String(applicant.passport))) &&
        (!applicant.residence ||
          !v.residences?.length ||
          v.residences.includes(String(applicant.residence))),
    );
    const r = suitable[0] || current[0];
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
      passport_countries: current.some((v) => !v.passports.length)
        ? []
        : [...new Set(current.flatMap((v) => v.passports))],
    });
  }
  return {
    ...pathway,
    informationOnly: Boolean(pathway.imported && !variants.some((v) => v.active)),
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
