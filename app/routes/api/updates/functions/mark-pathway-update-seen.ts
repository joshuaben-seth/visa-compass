import { pathwayUpdatesU, plansP } from '@/routes/api/plans/helpers/applications.ts';
import { json } from '@/routes/api/shared/http.ts';
import { endpoint } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import { and, eq, gte, sql } from 'drizzle-orm';
export const markPathwayUpdateSeen = endpoint(
  { member: true },
  async ({ env, params, user }) => {
    const id = params.updateId ?? '';

    await database(env.DB)
      .insert(schema.readUpdates)
      .select(
        database(env.DB)
          .select({
            userId: sql<string>`${user.id}`.as('userId'),
            updateId: pathwayUpdatesU.id,
          })
          .from(pathwayUpdatesU)
          .innerJoin(
            plansP,
            and(
              eq(plansP.pathwayId, pathwayUpdatesU.pathwayId),
              eq(plansP.userId, user.id),
              gte(pathwayUpdatesU.createdAt, plansP.createdAt),
            ),
          )
          .where(eq(pathwayUpdatesU.id, id)),
      )
      .onConflictDoNothing()
      .run();
    return json({ success: true });
  },
);
