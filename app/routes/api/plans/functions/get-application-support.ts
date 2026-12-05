import { ownerPlan } from '@/routes/api/plans/helpers/applications.ts';
import { json } from '@/routes/api/shared/http.ts';
import { endpoint, identifier } from '@/routes/api/shared/index.ts';
import { supportData, supportQueries } from '@/routes/api/support/helpers/queries.ts';
import { database } from '@db/client.ts';
export const getApplicationSupport = endpoint(
  { member: true },
  async ({ env, params, user }) => {
    const planId = identifier(params.planId);

    const plan = await ownerPlan(env, user, planId);

    return json(
      supportData(await database(env.DB).batch(supportQueries(env.DB, plan.id))),
    );
  },
);
