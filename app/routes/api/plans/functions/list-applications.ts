import { pathwaysCurrent, plansP } from '@/routes/api/plans/helpers/applications.ts';
import { json } from '@/routes/api/shared/http.ts';
import { endpoint } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import type { Pathway } from '@shared/domain.ts';
import { count, desc, eq, inArray, sql } from 'drizzle-orm';
export const listApplications = endpoint({ member: true }, async ({ env, user }) => {
  const plans = await database(env.DB)
    .select({
      id: plansP.id,
      created_at: plansP.createdAt,
      snapshot: plansP.snapshot,
      latest: pathwaysCurrent.revision,
      published: inArray(
        pathwaysCurrent.id,
        database(env.DB)
          .select({ id: schema.visiblePathways.id })
          .from(schema.visiblePathways),
      ).as('published'),
      complete:
        sql<number>`${database(env.DB).select({ count: count() }).from(schema.planChecks).where(eq(schema.planChecks.planId, plansP.id))}`.as(
          'complete',
        ),
    })
    .from(plansP)
    .innerJoin(pathwaysCurrent, eq(pathwaysCurrent.id, plansP.pathwayId))
    .where(eq(plansP.userId, user.id))
    .orderBy(desc(plansP.createdAt))
    .all();
  return json(
    plans.map((plan) => {
      const { country, country_code, title, category, requirements, revision } =
        JSON.parse(plan.snapshot) as Pathway;
      return {
        ...plan,
        snapshot: { country, country_code, title, category, revision },
        total: requirements.length,
      };
    }),
  );
});
