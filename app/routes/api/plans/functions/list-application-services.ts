import { ownerPlan } from '@/routes/api/plans/helpers/applications.ts';
import { serviceList } from '@/routes/api/plans/helpers/orders.ts';
import { json } from '@/routes/api/shared/http.ts';
import { endpoint, identifier } from '@/routes/api/shared/index.ts';
export const listApplicationServices = endpoint(
  { member: true },
  async ({ env, params, user }) => {
    const planId = identifier(params.planId);

    const plan = await ownerPlan(env, user, planId);
    return json(await serviceList(env, user, plan));
  },
);
