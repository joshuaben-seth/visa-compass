import { requireEditable } from '@/routes/api/billing/helpers/access.ts';
import { ownerPlan } from '@/routes/api/plans/helpers/applications.ts';
import { notePayload } from '@/routes/api/plans/helpers/payloads.ts';
import { HttpError, json } from '@/routes/api/shared/http.ts';
import { endpoint, identifier, payload } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import { and, eq } from 'drizzle-orm';
export const updateApplicationNote = endpoint(
  { member: true },
  async ({ request, env, params, user }) => {
    const input = await payload(request, notePayload);
    const planId = identifier(params.planId);
    const value = input.note;

    await ownerPlan(env, user, planId);
    await requireEditable(env, user, planId);
    if (typeof value !== 'string' || value.length > 4000)
      throw new HttpError(400, 'Use up to 4,000 characters for a note.');

    await database(env.DB)
      .update(schema.plans)
      .set({ note: value.trim() })
      .where(and(eq(schema.plans.id, planId), eq(schema.plans.userId, user.id)))
      .run();
    return json({ saved: true });
  },
);
