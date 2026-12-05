import { HttpError, json } from '@/routes/api/shared/http.ts';
import { endpoint, identifier } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import { and, eq, sql } from 'drizzle-orm';
export const markPathwayReviewed = endpoint(
  { admin: 'pathways' },
  async ({ env, params }) => {
    const id = identifier(params.pathwayId, 'pathway');

    const result = await database(env.DB)
      .update(schema.pathways)
      .set({ reviewedOn: sql`date('now')` })
      .where(and(eq(schema.pathways.id, id), eq(schema.pathways.archived, 0)))
      .run();
    if (!result.meta.changes) throw new HttpError(404, 'Pathway not found.');

    return json({ success: true });
  },
);
