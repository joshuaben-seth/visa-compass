import { unpack } from '@/routes/api/pathways/helpers/catalogue.ts';
import { enrichPathway } from '@/routes/api/providers/helpers/catalogue.ts';
import { HttpError, json } from '@/routes/api/shared/http.ts';
import { endpoint, identifier } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import type { PathwayRecord } from '@shared/domain.ts';
import { eq } from 'drizzle-orm';
export const getAdminPathway = endpoint(
  { admin: 'pathways' },
  async ({ env, params }) => {
    const pathwayId = identifier(params.pathwayId, 'pathway');
    const fullRecord = (row: PathwayRecord) => ({
      ...unpack(row),
      research: JSON.parse(row.research_evidence || 'null'),
    });
    const row = await database(env.DB)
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
      .where(eq(schema.pathways.id, pathwayId))
      .get();
    if (!row) throw new HttpError(404, 'Pathway unavailable.');
    return json(
      row.imported ? await enrichPathway(env, fullRecord(row)) : fullRecord(row),
    );
  },
);
