import { HttpError, json, text } from '@/routes/api/shared/http.ts';
import { endpoint, payload } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import type { DocumentSummary } from '@shared/domain.ts';
import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
const requestSchema = z.object({
  received: z.boolean().optional(),
  feedback: z.record(z.string(), z.string()).default({}),
});
export const completeDocumentReview = endpoint(
  { admin: 'support' },
  async ({ request, env, params }) => {
    const id = params.reviewId ?? '';
    const review =
      id &&
      (await database(env.DB)
        .select({
          id: schema.documentReviews.id,
          plan_id: schema.documentReviews.planId,
          user_id: schema.documentReviews.userId,
          files: schema.documentReviews.files,
          feedback: schema.documentReviews.feedback,
          free: schema.documentReviews.free,
          fee: schema.documentReviews.fee,
          currency: schema.documentReviews.currency,
          state: schema.documentReviews.state,
          created_at: schema.documentReviews.createdAt,
        })
        .from(schema.documentReviews)
        .where(eq(schema.documentReviews.id, id))
        .get());
    if (!review) throw new HttpError(404, 'Review unavailable.');
    const files = JSON.parse(review.files) as DocumentSummary[];
    const input = await payload(request, requestSchema, 120000);
    if (input.received) throw new HttpError(409, 'Payment is confirmed through Bachs.');
    if (!['queued', 'legacy_payment'].includes(review.state))
      throw new HttpError(409, 'This review is not awaiting feedback.');
    const feedback = Object.fromEntries(
      files.map((d) => [
        d.id,
        text(input.feedback?.[d.id], 2000, 'Feedback for ' + d.name),
      ]),
    );
    const [result] = await database(env.DB).batch([
      database(env.DB)
        .update(schema.documentReviews)
        .set({ state: 'complete', feedback: JSON.stringify(feedback) })
        .where(
          and(
            eq(schema.documentReviews.id, id),
            sql`${schema.documentReviews.state} IN ('queued','legacy_payment')`,
          ),
        ),
      database(env.DB)
        .update(schema.serviceOrders)
        .set({ state: 'complete' })
        .where(
          and(
            eq(schema.serviceOrders.id, id),
            eq(schema.serviceOrders.state, 'staff_queue'),
          ),
        ),
    ]);
    if (!result.meta.changes)
      throw new HttpError(409, 'This review has already been completed.');
    return json({ saved: true });
  },
);
