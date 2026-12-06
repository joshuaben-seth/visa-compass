import { endpoint, identifier } from '@/routes/api/shared/request.ts';
import { HttpError, json } from '@/routes/api/shared/http.ts';
import { database } from '@db/client.ts';
import { pathways, currentVisaSources } from '@db/schema.ts';
import { and, eq, exists, sql } from 'drizzle-orm';

export const retryPublication = endpoint(
  { admin: 'pathways' },
  async ({ env, params }) => {
    const db = database(env.DB);
    const id = identifier(params.pathwayId, 'pathway');
    const result = await db
      .update(pathways)
      .set({
        publicationReview: sql`json_set(${pathways.publicationReview}, '$.state', 'queued', '$.reason', 'Queued for verification against the official route page.', '$.nextAt', 0, '$.failures', 0)`,
      })
      .where(
        and(
          eq(pathways.id, id),
          eq(pathways.archived, 0),
          eq(pathways.published, 0),
          eq(pathways.editorOverride, 0),
          sql`json_extract(${pathways.publicationReview}, '$.state') in ('blocked','retry')`,
          exists(
            db
              .select({ id: currentVisaSources.pathwayId })
              .from(currentVisaSources)
              .where(
                and(
                  eq(currentVisaSources.pathwayId, id),
                  eq(currentVisaSources.provider, 'nomadterminal'),
                  eq(currentVisaSources.enabled, 1),
                ),
              ),
          ),
        ),
      )
      .run();
    if (!result.meta.changes)
      throw new HttpError(
        409,
        'This pathway cannot be queued in its current state. Reload the list.',
      );
    return json({ queued: true });
  },
);
