import { endpoint, payload } from '@/routes/api/shared/index.ts';
import { json } from '@/routes/api/shared/http.ts';
import { database } from '@db/client.ts';
import { pathways } from '@db/schema.ts';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';

export const publishPathways = endpoint(
  { admin: 'pathways' },
  async ({ request, env }) => {
    const input = await payload(
      request,
      z.object({
        ids: z.array(z.string().min(1).max(200)).min(1).max(500),
      }),
    );
    const db = database(env.DB);
    const batches = [];
    for (let offset = 0; offset < input.ids.length; offset += 80) {
      batches.push(
        db
          .update(pathways)
          .set({
            published: 1,
            revision: sql`${pathways.revision}+1`,
          })
          .where(
            and(
              inArray(pathways.id, input.ids.slice(offset, offset + 80)),
              eq(pathways.archived, 0),
              eq(pathways.published, 0),
            ),
          ),
      );
    }
    const results = await db.batch(
      batches as [(typeof batches)[number], ...typeof batches],
    );
    return json({
      published: results.reduce((total, result) => total + result.meta.changes, 0),
    });
  },
);
