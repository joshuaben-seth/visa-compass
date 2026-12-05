import {
  pathwaysP,
  pathwayUpdatesU,
  plansSave,
  readUpdatesR,
} from '@/routes/api/plans/helpers/applications.ts';
import { json } from '@/routes/api/shared/http.ts';
import { endpoint } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import { and, asc, desc, eq, gte, sql } from 'drizzle-orm';
export const listPathwayUpdates = endpoint({ member: true }, async ({ env, user }) => {
  return json(
    await database(env.DB)
      .select({
        id: pathwayUpdatesU.id,
        note: pathwayUpdatesU.note,
        created_at: pathwayUpdatesU.createdAt,
        title: pathwaysP.title,
        plan_id: plansSave.id,
        seen: sql<number>`${readUpdatesR.updateId} IS NOT NULL`.as('seen'),
      })
      .from(pathwayUpdatesU)
      .innerJoin(pathwaysP, eq(pathwaysP.id, pathwayUpdatesU.pathwayId))
      .innerJoin(
        plansSave,
        and(eq(plansSave.pathwayId, pathwaysP.id), eq(plansSave.userId, user.id)),
      )
      .leftJoin(
        readUpdatesR,
        and(
          eq(readUpdatesR.updateId, pathwayUpdatesU.id),
          eq(readUpdatesR.userId, plansSave.userId),
        ),
      )
      .where(gte(pathwayUpdatesU.createdAt, plansSave.createdAt))
      .orderBy(asc(sql`seen`), desc(pathwayUpdatesU.createdAt))
      .limit(100)
      .all(),
  );
});
