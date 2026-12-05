import { downloadDocument } from '@/routes/api/documents/helpers/download-document.ts';
import { HttpError } from '@/routes/api/shared/http.ts';
import { endpoint } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import { eq } from 'drizzle-orm';
export const getReviewDocument = endpoint(
  { admin: 'support' },
  async ({ request, env, params }) => {
    const id = params.reviewId ?? '';
    const file = params.documentId ?? '';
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
    const files = JSON.parse(review.files);

    if (!files.some((document: { id: string }) => document.id === file))
      throw new HttpError(404, 'Review document unavailable.');
    return downloadDocument(env, review.user_id, file, request);
  },
);
