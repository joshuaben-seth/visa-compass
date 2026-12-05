import { milestone } from '@/routes/api/analytics/helpers/index.ts';
import { requireEditable } from '@/routes/api/billing/helpers/access.ts';
import { ownerPlan } from '@/routes/api/plans/helpers/applications.ts';
import { checkPayload } from '@/routes/api/plans/helpers/payloads.ts';
import { HttpError, json } from '@/routes/api/shared/http.ts';
import { endpoint, identifier, payload } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import { hasPlanRevision } from '@db/conditions.ts';
import * as schema from '@db/schema.ts';
import { and, eq, sql } from 'drizzle-orm';
export const updateChecklistItem = endpoint(
  { member: true },
  async ({ request, env, params, user }) => {
    const input = await payload(request, checkPayload);
    if (typeof input.complete !== 'boolean')
      throw new HttpError(400, 'Choose a checklist status.');
    const planId = identifier(params.planId);
    const itemId = params.itemId ?? '';
    const complete = input.complete;

    const plan = await ownerPlan(env, user, planId);
    await requireEditable(env, user, planId);
    if (!plan.pathway.requirements.some((item) => item.id === itemId))
      throw new HttpError(404, 'Checklist item not found.');
    const result = complete
      ? (
          await database(env.DB).batch([
            database(env.DB)
              .insert(schema.planChecks)
              .select(
                database(env.DB)
                  .select({
                    planId: sql<string>`${schema.plans.id}`.as('planId'),
                    itemId: sql<string>`${itemId}`.as('itemId'),
                  })
                  .from(schema.plans)
                  .where(
                    and(
                      eq(schema.plans.id, planId),
                      sql`json_extract(${schema.plans.snapshot},'$.revision') = ${plan.pathway.revision}`,
                    ),
                  ),
              )
              .onConflictDoNothing({
                target: [schema.planChecks.planId, schema.planChecks.itemId],
              }),
            milestone(env, 'First Preparation Step Completed', planId, user.id, {
              action: 'checklist',
            }),
          ])
        )[0]
      : await database(env.DB)
          .delete(schema.planChecks)
          .where(
            and(
              eq(schema.planChecks.planId, planId),
              eq(schema.planChecks.itemId, itemId),
              hasPlanRevision(database(env.DB), planId, plan.pathway.revision),
            ),
          )
          .run();
    if (
      !result.meta.changes &&
      (await ownerPlan(env, user, planId)).pathway.revision !== plan.pathway.revision
    ) {
      throw new HttpError(409, 'Your checklist changed. Reload your plan.');
    }
    return json({ success: true });
  },
);
