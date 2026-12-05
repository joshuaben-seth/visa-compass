import { json } from '@/routes/api/shared/http.ts';
import { endpoint } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import { inArray, max } from 'drizzle-orm';
export const listActionAdministrators = endpoint(
  { admin: 'actions' },
  async ({ env }) => {
    const db = database(env.DB);
    const latest = db
      .select({ id: max(schema.adminActions.id) })
      .from(schema.adminActions)
      .groupBy(schema.adminActions.actorId);
    return json(
      await db
        .select({
          actor_id: schema.adminActions.actorId,
          actor_email: schema.adminActions.actorEmail,
        })
        .from(schema.adminActions)
        .where(inArray(schema.adminActions.id, latest))
        .orderBy(schema.adminActions.actorEmail, schema.adminActions.actorId)
        .all(),
    );
  },
);
