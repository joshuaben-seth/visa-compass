import { unpack } from '@/routes/api/pathways/helpers/catalogue.ts';
import { json } from '@/routes/api/shared/http.ts';
import { endpoint } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import type { PathwayRecord } from '@shared/domain.ts';
import { asc } from 'drizzle-orm';
export const listAdminPathways = endpoint(
  { admin: 'pathways' },
  async ({ request, env }) => {
    const fullRecord = (row: PathwayRecord) => ({
      ...unpack(row),
      research: JSON.parse(row.research_evidence || 'null'),
    });
    if (new URL(request.url).searchParams.get('view') === 'list') {
      const items = await database(env.DB)
        .select({
          id: schema.pathways.id,
          title: schema.pathways.title,
          country_code: schema.pathways.countryCode,
          country: schema.pathways.country,
          category: schema.pathways.category,
          published: schema.pathways.published,
          archived: schema.pathways.archived,
          facts: schema.pathways.facts,
        })
        .from(schema.pathways)
        .orderBy(asc(schema.pathways.country), asc(schema.pathways.title))
        .all();
      return json(items.map((p) => ({ ...p, facts: JSON.parse(p.facts || '{}') })));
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
