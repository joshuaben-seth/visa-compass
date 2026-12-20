import { json } from '@/routes/api/shared/http.ts';
import { endpoint } from '@/routes/api/shared/index.ts';
import {
  documentReviewsR,
  plansP,
  processingEnquiriesE,
  usersU,
} from '@/routes/api/support/helpers/desk.ts';
import { unpackReview as unpack } from '@/routes/api/support/helpers/queries.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import { reviewProviders } from '../helpers/review-jobs.ts';
import type { ServiceSelection } from '@shared/domain.ts';
import { asc, desc, eq, sql } from 'drizzle-orm';
export const getSupportDesk = endpoint({ admin: 'support' }, async ({ env }) => {
  const [settings, reviews, enquiries, usage, jobs, providers] = await Promise.all([
    database(env.DB)
      .select({
        id: schema.reviewSettings.id,
        allowance: schema.reviewSettings.allowance,
        fee: schema.reviewSettings.fee,
        repeatFee: schema.reviewSettings.repeatFee,
        currency: schema.reviewSettings.currency,
      })
      .from(schema.reviewSettings)
      .get(),
    database(env.DB)
      .select({
        id: documentReviewsR.id,
        plan_id: documentReviewsR.planId,
        user_id: documentReviewsR.userId,
        files: documentReviewsR.files,
        selection: schema.serviceOrders.selection,
        feedback: documentReviewsR.feedback,
        free: documentReviewsR.free,
        fee: documentReviewsR.fee,
        currency: documentReviewsR.currency,
        state: documentReviewsR.state,
        created_at: documentReviewsR.createdAt,
        title: sql<string>`json_extract(${plansP.snapshot},'$.title')`.as('title'),
        email: usersU.email,
      })
      .from(documentReviewsR)
      .leftJoin(schema.serviceOrders, eq(schema.serviceOrders.id, documentReviewsR.id))
      .innerJoin(plansP, eq(plansP.id, documentReviewsR.planId))
      .innerJoin(usersU, eq(usersU.id, documentReviewsR.userId))
      .orderBy(
        asc(sql`${documentReviewsR.state}='complete'`),
        desc(documentReviewsR.createdAt),
      )
      .all(),
    database(env.DB)
      .select({
        plan_id: processingEnquiriesE.planId,
        message: processingEnquiriesE.message,
        reply: processingEnquiriesE.reply,
        created_at: processingEnquiriesE.createdAt,
        title: sql<string>`json_extract(${plansP.snapshot},'$.title')`.as('title'),
        email: usersU.email,
      })
      .from(processingEnquiriesE)
      .innerJoin(plansP, eq(plansP.id, processingEnquiriesE.planId))
      .innerJoin(usersU, eq(usersU.id, plansP.userId))
      .orderBy(desc(processingEnquiriesE.createdAt))
      .all(),
    database(env.DB)
      .select({ total: sql<number>`count(*)`.as('total') })
      .from(schema.documentReviews)
      .where(
        sql`strftime('%Y-%m',${schema.documentReviews.createdAt})=strftime('%Y-%m','now')`,
      )
      .get(),
    database(env.DB)
      .select({
        id: schema.reviewJobs.id,
        reviewId: schema.reviewJobs.reviewId,
        provider: schema.reviewJobs.provider,
        state: schema.reviewJobs.state,
        report: schema.reviewJobs.report,
        createdAt: schema.reviewJobs.createdAt,
      })
      .from(schema.reviewJobs)
      .orderBy(desc(schema.reviewJobs.createdAt)),
    reviewProviders(env),
  ]);
  return json({
    settings,
    reviews: reviews.map(({ selection, ...row }) => {
      const trip = JSON.parse(selection ?? '{}') as ServiceSelection;
      return {
        ...unpack(row),
        providers: providers.filter((provider) =>
          provider.purposes.includes(trip.category ?? ''),
        ),
        providerConsent: trip.providerConsent === true,
        from: trip.from,
        purpose: trip.purpose,
        depart: trip.depart,
        returnDate: trip.returnDate,
        jobs: jobs.filter((job) => job.reviewId === row.id),
      };
    }),
    enquiries,
    usage,
  });
});
