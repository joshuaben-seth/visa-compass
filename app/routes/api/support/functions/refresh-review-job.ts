import { database } from '@db/client.ts';
import { reviewJobs } from '@db/schema.ts';
import { endpoint, HttpError, payload } from '@/routes/api/shared/index.ts';
import { Opaige } from '@/routes/api/providers/helpers/opaige.ts';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { saveJobResponse } from '../helpers/review-jobs.ts';

export const refreshReviewJob = endpoint(
  { admin: 'support' },
  async ({ env, params, request }) => {
    await payload(request, z.object({}));
    const job = await database(env.DB)
      .select()
      .from(reviewJobs)
      .where(eq(reviewJobs.id, params.jobId ?? ''))
      .get();
    if (
      !job?.remoteId ||
      !job.pages ||
      job.state !== 'pending' ||
      job.provider !== 'opaige'
    )
      throw new HttpError(409, 'This job is not awaiting a provider response.');
    const data = await new Opaige(env).request(
      '/file-review/' + encodeURIComponent(job.remoteId),
    );
    await saveJobResponse(env, job.id, data, job.pages);
    return { saved: true };
  },
);
