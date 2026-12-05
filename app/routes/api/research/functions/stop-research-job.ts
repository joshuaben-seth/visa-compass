import { endpoint, payload } from '@/routes/api/shared/index.ts';
import { z } from 'zod';
const requestSchema = z.object({ id: z.uuid() });
export const stopResearchJob = endpoint(
  { admin: 'research' },
  async ({ request, env, user }) => {
    return env.RESEARCH_JOBS.getByName(user.id).stop(
      (await payload(request, requestSchema)).id,
    );
  },
);
