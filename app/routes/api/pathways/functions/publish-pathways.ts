import { endpoint, payload } from '@/routes/api/shared/index.ts';
import { json } from '@/routes/api/shared/http.ts';
import { database } from '@db/client.ts';
import { enabledCountries, pathways, visiblePathways } from '@db/schema.ts';
import { and, eq, exists, notExists, sql } from 'drizzle-orm';
import { pathwaySelectionPayload } from '../helpers/payloads.ts';
import { selectedPathways } from '../helpers/selected-pathways.ts';

export const publishPathways = endpoint(
  { admin: 'pathways' },
  async ({ request, env }) => {
    const { ids } = await payload(request, pathwaySelectionPayload);
    const db = database(env.DB);
    const published = await db
      .update(pathways)
      .set({
        published: 1,
        editorOverride: pathways.imported,
        publicationReview: null,
        revision: sql`${pathways.revision}+1`,
      })
      .where(
        and(
          selectedPathways(db, ids),
          eq(pathways.archived, 0),
          exists(
            db
              .select({ code: enabledCountries.code })
              .from(enabledCountries)
              .where(eq(enabledCountries.code, pathways.countryCode)),
          ),
          notExists(
            db
              .select({ id: visiblePathways.id })
              .from(visiblePathways)
              .where(eq(visiblePathways.id, pathways.id)),
          ),
        ),
      )
      .returning({ id: pathways.id })
      .all();
    return json({ published: published.length });
  },
);
