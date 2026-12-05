import { openPathway, requireEditable } from '@/routes/api/billing/helpers/access.ts';
import {
  applicationPathway,
  ownerPlan,
} from '@/routes/api/plans/helpers/applications.ts';
import { refreshPayload } from '@/routes/api/plans/helpers/payloads.ts';
import { json } from '@/routes/api/shared/http.ts';
import { endpoint, identifier, payload } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import { hasPlanRevision } from '@db/conditions.ts';
import * as schema from '@db/schema.ts';
import { and, eq, notInArray, sql } from 'drizzle-orm';
export const refreshApplication = endpoint(
  { member: true },
  async ({ request, env, params, user }) => {
    const id = identifier(params.planId);
    const passport = request.headers.get('Content-Type')?.startsWith('application/json')
      ? (await payload(request, refreshPayload)).passport
      : undefined;

    const plan = await ownerPlan(env, user, id);
    await requireEditable(env, user, id);
    const { pathway: latest } = await openPathway(env, user, plan.pathwayId);
    if (latest.revision <= plan.pathway.revision) return json({ success: true });
    const updated = await applicationPathway(
      env,
      user,
      latest,
      passport ?? plan.pathway.application_passport,
    );
    const before = new Map(
      plan.pathway.requirements.map(({ id, label, detail, document }) => [
        id,
        JSON.stringify([label, detail, document]),
      ]),
    );
    const keep = updated.requirements
      .filter(
        ({ id, label, detail, document }) =>
          before.get(id) === JSON.stringify([label, detail, document]),
      )
      .map((item) => item.id);
    await database(env.DB).batch([
      database(env.DB)
        .delete(schema.planChecks)
        .where(
          and(
            eq(schema.planChecks.planId, plan.id),
            keep.length ? notInArray(schema.planChecks.itemId, keep) : undefined,
            hasPlanRevision(database(env.DB), plan.id, plan.pathway.revision),
          ),
        ),
      database(env.DB)
        .update(schema.plans)
        .set({ snapshot: JSON.stringify(updated) })
        .where(
          and(
            eq(schema.plans.id, plan.id),
            sql`json_extract(${schema.plans.snapshot},'$.revision') = ${plan.pathway.revision}`,
          ),
        ),
    ]);
    return json({ success: true });
  },
);
