import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import type { DocumentReview, DocumentSummary } from '@shared/domain.ts';
import { desc, eq, sql } from 'drizzle-orm';
export const unpackReview = <Row extends DocumentReview>(row: Row) => ({
  ...row,
  files: JSON.parse(row.files) as DocumentSummary[],
  feedback: JSON.parse(row.feedback) as Record<string, string>,
});

export function supportQueries(db: D1Database, planId: string) {
  return [
    database(db)
      .select({
        fee: schema.reviewSettings.fee,
        currency: schema.reviewSettings.currency,
      })
      .from(schema.reviewSettings),
    database(db)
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
      .where(eq(schema.documentReviews.planId, planId))
      .orderBy(desc(schema.documentReviews.createdAt), desc(sql`rowid`)),
    database(db)
      .select({
        message: schema.processingEnquiries.message,
        reply: schema.processingEnquiries.reply,
      })
      .from(schema.processingEnquiries)
      .where(eq(schema.processingEnquiries.planId, planId)),
  ] as const;
}

export function supportData([
  terms,
  reviews,
  enquiry,
]: import('drizzle-orm/batch').BatchResponse<ReturnType<typeof supportQueries>>) {
  return {
    terms: terms[0],
    reviews: reviews.map(unpackReview),
    enquiry: enquiry[0] ?? null,
  };
}
