import { database } from '@db/client.ts';
import { billingMode } from '@/routes/api/billing/helpers/access.ts';
import { documentReviews, serviceOrders } from '@db/schema.ts';
import { endpoint, HttpError, payload } from '@/routes/api/shared/index.ts';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { sendReviewJob } from '../helpers/review-jobs.ts';

export const startReviewJob = endpoint(
  { admin: 'support' },
  async ({ request, params, env, user }) => {
    const { provider } = await payload(
      request,
      z.object({ provider: z.string().min(1) }),
    );
    const review = await database(env.DB)
      .select({
        id: documentReviews.id,
        userId: documentReviews.userId,
        selection: serviceOrders.selection,
      })
      .from(documentReviews)
      .innerJoin(serviceOrders, eq(documentReviews.id, serviceOrders.id))
      .where(
        and(
          eq(documentReviews.id, params.reviewId ?? ''),
          eq(documentReviews.state, 'queued'),
          eq(serviceOrders.mode, billingMode(env)),
          eq(serviceOrders.state, 'staff_queue'),
        ),
      )
      .get();
    if (!review) throw new HttpError(409, 'Choose a pending paid review.');
    return sendReviewJob(
      env,
      review.id,
      review.userId,
      user.id,
      provider,
      JSON.parse(review.selection),
    );
  },
);
