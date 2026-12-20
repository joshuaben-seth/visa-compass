import { database } from '@db/client.ts';
import { currentVisaSources as sources, pathways } from '@db/schema.ts';
import type { VisaRecord } from '@shared/domain.ts';
import type { PublicationReview } from '@shared/publication.ts';
import type { Env } from '@workers/env.ts';
import { and, asc, eq, exists, isNull, or, sql } from 'drizzle-orm';
import { PublicationHold, verifyPublication } from './publication-evidence.ts';

export async function advancePublicationQueue(env: Env) {
  const db = database(env.DB);
  await db
    .update(pathways)
    .set({
      published: 1,
      revision: sql`${pathways.revision}+1`,
    })
    .where(
      and(
        eq(pathways.imported, 1),
        eq(pathways.archived, 0),
        eq(pathways.published, 0),
        eq(pathways.editorOverride, 0),
      ),
    )
    .run();
  const now = Date.now();
  const due = sql<number>`coalesce(json_extract(${pathways.publicationReview}, '$.nextAt'),0)`;
  const state = sql<string>`json_extract(${pathways.publicationReview}, '$.state')`;
  const eligible = and(
    eq(pathways.imported, 1),
    eq(pathways.archived, 0),
    or(
      eq(pathways.editorOverride, 0),
      and(
        eq(pathways.published, 1),
        eq(pathways.editorOverride, 1),
        sql`${pathways.publicationReview} is not null`,
      ),
    ),
    or(
      isNull(pathways.publicationReview),
      sql`${state} in ('queued','checking','retry','verified')`,
    ),
    sql`${due} <= ${now}`,
  );
  const active = and(
    eq(sources.provider, 'nomadterminal'),
    eq(sources.enabled, 1),
    eq(sources.pathwayId, pathways.id),
  );
  const rows = await db
    .select({
      id: pathways.id,
      revision: pathways.revision,
      published: pathways.published,
      review: pathways.publicationReview,
      run: sources.run,
      external: sources.externalId,
      payload: sources.payload,
    })
    .from(pathways)
    .innerJoin(sources, active)
    .where(eligible)
    .orderBy(
      asc(pathways.published),
      asc(sql`CASE ${state} WHEN 'queued' THEN 0 WHEN 'retry' THEN 1 ELSE 2 END`),
      asc(due),
      asc(pathways.id),
    )
    .limit(4)
    .all();
  await Promise.all(
    rows.map(async (row) => {
      const record: VisaRecord = JSON.parse(row.payload);
      const current = and(
        eq(pathways.id, row.id),
        eq(pathways.revision, row.revision),
        eq(pathways.archived, 0),
        exists(
          db
            .select({ id: sources.pathwayId })
            .from(sources)
            .where(
              and(
                active,
                eq(sources.run, row.run),
                eq(sources.externalId, row.external),
                eq(sources.payload, row.payload),
              ),
            ),
        ),
      );
      const lease: PublicationReview = {
        ...row.review,
        state: 'checking',
        reason: 'Checking the official route page.',
        checkedAt: now,
        nextAt: now + 300000,
        source: row.published ? (row.review?.source ?? record.source) : record.source,
      };
      const claim = await db
        .update(pathways)
        .set({ publicationReview: lease })
        .where(
          and(
            current,
            eligible,
            row.review
              ? eq(pathways.publicationReview, row.review)
              : isNull(pathways.publicationReview),
          ),
        )
        .run();
      if (!claim.meta.changes) return;
      const owned = and(current, eq(pathways.publicationReview, lease));
      const enrichment = row.review?.state === 'verified';
      try {
        if (!env.OPENROUTER_API_KEY) throw new Error('OpenRouter is not configured.');
        const verified = await verifyPublication(
          env,
          { title: record.title, country: record.country, source: lease.source },
          enrichment,
        );
        const requirements = record.requirements.filter(
          (item) => item.id === 'attribution',
        );
        for (const item of verified.documents) {
          const digest = await crypto.subtle.digest(
            'SHA-256',
            new TextEncoder().encode(item.label.toLowerCase()),
          );
          const id =
            'authority-' +
            Array.from(new Uint8Array(digest).slice(0, 8), (byte) =>
              byte.toString(16).padStart(2, '0'),
            ).join('');
          if (!requirements.some((step) => step.id === id))
            requirements.push({
              id,
              label: item.label,
              detail: item.guidance.value,
              source: verified.source,
              document: true,
            });
        }
        await db
          .update(pathways)
          .set({
            source: verified.source,
            title: record.title,
            summary: verified.summary,
            eligibility: verified.eligibility,
            fees: verified.fees,
            timing: verified.timing,
            requirements: JSON.stringify(requirements),
            published: 1,
            editorOverride: 1,
            revision: sql`${pathways.revision}+1`,
            reviewedOn: new Date(now).toISOString().slice(0, 10),
            publicationReview: {
              state: enrichment ? 'enriched' : 'verified',
              reason: enrichment
                ? 'Official details checked.'
                : 'Published. Additional details are queued.',
              checkedAt: now,
              nextAt: 0,
              source: verified.source,
              model: verified.model,
              evidence: verified.evidence,
            },
          })
          .where(owned)
          .run();
      } catch (error) {
        const failures = (row.review?.failures ?? 0) + 1;
        const blocked = error instanceof PublicationHold || failures >= 3;
        const reason =
          error instanceof PublicationHold
            ? error.message
            : error instanceof Error &&
                (error.message.startsWith('The authority page') ||
                  error.message.startsWith('OpenRouter'))
              ? error.message
              : 'Verification did not complete. Check the official page and the verification service.';
        await db
          .update(pathways)
          .set({
            publicationReview: {
              ...lease,
              state: blocked ? 'blocked' : 'retry',
              reason: reason.slice(0, 400),
              failures,
              nextAt: blocked ? 0 : now + failures * 300000,
            },
          })
          .where(owned)
          .run();
      }
    }),
  );
}
