import { ownerPlan } from '@/routes/api/plans/helpers/applications.ts';
import { HttpError, json, text } from '@/routes/api/shared/http.ts';
import { endpoint, identifier, payload } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import { z } from 'zod';
const requestSchema = z.object({
  kind: z.enum(['enquiry', 'review']),
  message: z.string().max(1000).default(''),
});
export const createProcessingEnquiry = endpoint(
  { member: true },
  async ({ request, env, params, user }) => {
    const planId = identifier(params.planId);
    await ownerPlan(env, user, planId);

    const input = await payload(request, requestSchema);
    if (input.kind === 'enquiry') {
      const message = text(input.message ?? '', 1000, 'Enquiry', false);
      await database(env.DB)
        .insert(schema.processingEnquiries)
        .values({ planId: planId, message: message })
        .onConflictDoNothing()
        .run();
      return json({ submitted: true });
    }
    throw new HttpError(409, 'Open a review quote and pay through Bachs.');
  },
);
