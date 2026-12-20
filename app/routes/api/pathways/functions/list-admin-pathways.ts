import { unpack } from '@/routes/api/pathways/helpers/catalogue.ts';
import { json } from '@/routes/api/shared/http.ts';
import { endpoint } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import type { PathwayRecord } from '@shared/domain.ts';
import { and, asc, eq, sql } from 'drizzle-orm';
export const listAdminPathways = endpoint(
  { admin: 'pathways' },
  async ({ url, env }) => {
    const fullRecord = (row: PathwayRecord) => ({
      ...unpack(row),
      research: JSON.parse(row.research_evidence || 'null'),
    });
    if (url.searchParams.get('view') === 'list') {
      const db = database(env.DB);
      const items = await db
        .select({
          id: schema.pathways.id,
          title: schema.pathways.title,
          country_code: schema.pathways.countryCode,
          country: schema.pathways.country,
          category: schema.pathways.category,
          published: schema.pathways.published,
          archived: schema.pathways.archived,
          facts: schema.pathways.facts,
          imported: schema.pathways.imported,
          edited: schema.pathways.editorOverride,
          source: schema.pathways.source,
          review: schema.pathways.publicationReview,
          sourceIssue: sql<string | null>`${db
            .select({
              reason: sql<string>`CASE
                WHEN ${schema.visaSources.needsMapping} = 1 THEN 'The provider marked this as a possible duplicate. Review its pathway mapping.'
                WHEN ${schema.visaSources.expires} <= strftime('%Y-%m-%dT%H:%M:%fZ','now') THEN 'The provider record expired. Refresh the provider catalogue.'
                WHEN coalesce(json_extract(${schema.visaSources.payload}, '$.effective'),'') > date('now') THEN 'The provider record has a future effective date. Check when this pathway opens.'
                WHEN ${schema.visaProviders.enabled} = 0 THEN 'The provider is disabled. Review its settings in Visa providers.'
                WHEN ${schema.visaProviders.id} <> 'nomadterminal' THEN 'This provider draft needs staff review. Check the source and publish it in the editor.'
                ELSE 'This purpose is outside the active provider catalogue. Review the enabled purposes in Visa providers.'
              END`,
            })
            .from(schema.visaSources)
            .innerJoin(
              schema.visaProviders,
              and(
                eq(schema.visaProviders.id, schema.visaSources.provider),
                eq(schema.visaProviders.activeRun, schema.visaSources.run),
              ),
            )
            .where(eq(schema.visaSources.pathwayId, schema.pathways.id))
            .orderBy(
              asc(schema.visaSources.needsMapping),
              asc(schema.visaSources.provider),
            )
            .limit(1)}`,
          countryEnabled: db.$count(
            schema.enabledCountries,
            eq(schema.enabledCountries.code, schema.pathways.countryCode),
          ),
          visible: db.$count(
            schema.visiblePathways,
            eq(schema.visiblePathways.id, schema.pathways.id),
          ),
          eligible: db.$count(
            schema.currentVisaSources,
            and(
              eq(schema.currentVisaSources.pathwayId, schema.pathways.id),
              eq(schema.currentVisaSources.provider, 'nomadterminal'),
              eq(schema.currentVisaSources.enabled, 1),
            ),
          ),
        })
        .from(schema.pathways)
        .orderBy(asc(schema.pathways.country), asc(schema.pathways.title))
        .all();
      return json(
        items.map(
          ({
            review,
            eligible,
            edited,
            imported,
            source,
            countryEnabled,
            visible,
            sourceIssue,
            ...p
          }) => {
            let reason =
              'Saved as a draft. Review the pathway and select Publish in directory.';
            if (imported && !eligible)
              reason =
                sourceIssue ??
                'The latest provider run has no source for this pathway. Review the provider run and pathway mapping.';
            if (eligible)
              reason =
                review?.reason ??
                'Queued for verification against the official route page.';
            if (edited && !p.published)
              reason = 'Staff-controlled draft. Review and publish it in the editor.';
            if (p.published && !visible)
              reason =
                sourceIssue ??
                'The pathway is marked for publication, but the latest provider run has no source. Review the provider run and pathway mapping.';
            if (p.published && !countryEnabled)
              reason =
                'This destination is hidden. Enable it in Countries to show eligible pathways.';
            return {
              ...p,
              facts: JSON.parse(p.facts || '{}'),
              directoryVisible: Boolean(visible),
              pendingReason: reason,
              publicationSource: review?.source ?? source,
              publicationCheckedAt: review?.checkedAt,
              publicationEvidence: review?.evidence,
              canRetryPublication: Boolean(
                !edited &&
                !p.published &&
                eligible &&
                (review?.state === 'blocked' || review?.state === 'retry'),
              ),
            };
          },
        ),
      );
    }
    return json(
      (
        await database(env.DB)
          .select({
            id: schema.pathways.id,
            country: schema.pathways.country,
            country_code: schema.pathways.countryCode,
            title: schema.pathways.title,
            category: schema.pathways.category,
            summary: schema.pathways.summary,
            eligibility: schema.pathways.eligibility,
            requirements: schema.pathways.requirements,
            source: schema.pathways.source,
            fees: schema.pathways.fees,
            timing: schema.pathways.timing,
            published: schema.pathways.published,
            reviewed_on: schema.pathways.reviewedOn,
            revision: schema.pathways.revision,
            archived: schema.pathways.archived,
            ai_enabled: schema.pathways.aiEnabled,
            ai_validated_at: schema.pathways.aiValidatedAt,
            ai_validated_revision: schema.pathways.aiValidatedRevision,
            ai_checked_at: schema.pathways.aiCheckedAt,
            ai_status: schema.pathways.aiStatus,
            facts: schema.pathways.facts,
            research_evidence: schema.pathways.researchEvidence,
            image_id: schema.pathways.imageId,
            passport_countries: schema.pathways.passportCountries,
            imported: schema.pathways.imported,
            import_version: schema.pathways.importVersion,
            editor_override: schema.pathways.editorOverride,
          })
          .from(schema.pathways)
          .orderBy(asc(schema.pathways.country), asc(schema.pathways.title))
          .all()
      ).map(fullRecord),
    );
  },
);
