import { billingMode } from '@/routes/api/billing/helpers/access.ts';
import { HttpError, validate } from '@/routes/api/shared/index.ts';
import { database, type Database } from '@db/client.ts';
import * as s from '@db/schema.ts';
import { staffPages } from '@shared/staff-pages.ts';
import type { Env } from '@workers/env.ts';
import { and, count, desc, eq, exists, gt, isNotNull, max, ne, sql } from 'drizzle-orm';
import { unionAll } from 'drizzle-orm/sqlite-core';
import { z } from 'zod';

export const pageSize = 25;
export const historySection = z.enum([
  'applications',
  'documents',
  'activity',
  'billing',
  'support',
  'notices',
]);
export type HistorySection = z.infer<typeof historySection>;

export function userFields(db: Database, env: Env) {
  return {
    id: s.users.id,
    name: s.users.name,
    email: s.users.email,
    created_at: s.users.createdAt,
    role: sql<
      'Owner' | 'Staff' | 'Member'
    >`CASE WHEN ${s.backofficeAdmins.owner}=1 THEN 'Owner' WHEN ${s.backofficeAdmins.id} IS NOT NULL THEN 'Staff' ELSE 'Member' END`.as(
      'role',
    ),
    paid: exists(
      db
        .select({ id: s.billingOrders.id })
        .from(s.billingOrders)
        .where(
          and(
            eq(s.billingOrders.userId, s.users.id),
            eq(s.billingOrders.mode, billingMode(env)),
            gt(s.billingOrders.paidUntil, Date.now()),
          ),
        ),
    ).as('paid'),
    applications:
      sql<number>`(${db.select({ count: count() }).from(s.plans).where(eq(s.plans.userId, s.users.id))})`.as(
        'applications',
      ),
  };
}

export async function registeredUserDetails(env: Env, id: string) {
  const db = database(env.DB);
  const record = await db
    .select({
      ...userFields(db, env),
      pages: s.backofficeAdmins.pages,
      google: isNotNull(s.users.googleSub).as('google'),
      handle: sql<
        string | null
      >`(${db.select({ handle: s.passkeyAccounts.handle }).from(s.passkeyAccounts).where(eq(s.passkeyAccounts.userId, s.users.id))})`.as(
        'handle',
      ),
      photo: sql<
        string | null
      >`(${db.select({ source: s.memberAvatars.source }).from(s.memberAvatars).where(eq(s.memberAvatars.userId, s.users.id))})`.as(
        'photo',
      ),
      files: sql<number>`(${db
        .select({ count: count() })
        .from(s.documents)
        .where(
          and(eq(s.documents.userId, s.users.id), eq(s.documents.status, 'ready')),
        )})`.as('files'),
      last_viewed: sql<number | null>`${db
        .select({ latest: max(s.memberPathwayHistory.lastViewed) })
        .from(s.memberPathwayHistory)
        .where(eq(s.memberPathwayHistory.userId, s.users.id))}`.as('last_viewed'),
      passports: sql<string>`${db
        .select({
          countries: sql<string>`json_group_array(${s.memberPassports.countryCode})`,
        })
        .from(s.memberPassports)
        .where(eq(s.memberPassports.userId, s.users.id))}`.as('passports'),
      free_plan: sql<string | null>`(${db
        .select({ title: s.pathways.title })
        .from(s.pathways)
        .innerJoin(s.plans, eq(s.plans.pathwayId, s.pathways.id))
        .where(
          and(eq(s.plans.id, s.users.freeApplication), eq(s.plans.userId, s.users.id)),
        )})`.as('free_plan'),
    })
    .from(s.users)
    .leftJoin(
      s.backofficeAdmins,
      and(eq(s.backofficeAdmins.email, s.users.email), ne(s.users.email, '')),
    )
    .where(eq(s.users.id, id))
    .get();
  if (!record) throw new HttpError(404, 'Registered user unavailable.');
  return {
    ...record,
    passports: JSON.parse(record.passports) as string[],
    pages:
      record.role === 'Owner'
        ? staffPages.map(([key]) => key)
        : (JSON.parse(record.pages ?? '[]') as string[]),
  };
}

export async function userHistory(
  env: Env,
  id: string,
  value: string | undefined,
  page: number,
) {
  const section = validate(historySection, value, 404);
  const db = database(env.DB);
  const limit = pageSize + 1;
  const offset = (page - 1) * pageSize;
  switch (section) {
    case 'applications':
      return db
        .select({
          Pathway: sql<string>`json_extract(${s.plans.snapshot},'$.title')`.as(
            'Pathway',
          ),
          Destination: sql<string>`json_extract(${s.plans.snapshot},'$.country')`.as(
            'Destination',
          ),
          Passport:
            sql<string>`coalesce(json_extract(${s.plans.snapshot},'$.application_passport'),'')`.as(
              'Passport',
            ),
          Progress:
            sql<string>`(${db.select({ count: count() }).from(s.planChecks).where(eq(s.planChecks.planId, s.plans.id))}) || ' / ' || json_array_length(${s.plans.snapshot},'$.requirements')`.as(
              'Progress',
            ),
          Started: s.plans.createdAt,
        })
        .from(s.plans)
        .where(eq(s.plans.userId, id))
        .orderBy(desc(s.plans.createdAt), s.plans.id)
        .limit(limit)
        .offset(offset)
        .all();
    case 'documents':
      return db
        .select({
          Filename: s.documents.name,
          Type: s.documents.tag,
          Format: s.documents.mime,
          Bytes: s.documents.size,
          Uploaded: s.documents.createdAt,
        })
        .from(s.documents)
        .where(and(eq(s.documents.userId, id), eq(s.documents.status, 'ready')))
        .orderBy(desc(s.documents.createdAt), s.documents.id)
        .limit(limit)
        .offset(offset)
        .all();
    case 'activity':
      return db
        .select({
          Pathway: s.pathways.title,
          Destination: s.pathways.country,
          Purpose: s.pathways.category,
          Viewed: s.memberPathwayHistory.lastViewed,
        })
        .from(s.memberPathwayHistory)
        .innerJoin(s.pathways, eq(s.pathways.id, s.memberPathwayHistory.pathwayId))
        .where(eq(s.memberPathwayHistory.userId, id))
        .orderBy(desc(s.memberPathwayHistory.lastViewed), s.pathways.id)
        .limit(limit)
        .offset(offset)
        .all();
    case 'billing':
      return db
        .select({
          Created: s.billingOrders.created,
          Environment: s.billingOrders.mode,
          Order_state: s.billingOrders.state,
          Subscription: s.billingOrders.status,
          Price:
            sql<string>`${s.billingPrices.amount} || ' ' || ${s.billingPrices.currency}`.as(
              'Price',
            ),
          Paid_until: sql<number | null>`nullif(${s.billingOrders.paidUntil},0)`.as(
            'Paid_until',
          ),
        })
        .from(s.billingOrders)
        .innerJoin(s.billingPrices, eq(s.billingPrices.id, s.billingOrders.priceId))
        .where(eq(s.billingOrders.userId, id))
        .orderBy(desc(s.billingOrders.created), s.billingOrders.id)
        .limit(limit)
        .offset(offset)
        .all();
    case 'notices':
      return db
        .select({
          Notice: s.policyAcceptances.policy,
          Version: s.policyAcceptances.version,
          Accepted: s.policyAcceptances.acceptedAt,
        })
        .from(s.policyAcceptances)
        .where(eq(s.policyAcceptances.subject, 'user:' + id))
        .orderBy(
          desc(s.policyAcceptances.acceptedAt),
          s.policyAcceptances.policy,
          s.policyAcceptances.version,
        )
        .limit(limit)
        .offset(offset)
        .all();
    case 'support': {
      const reviews = db
        .select({
          Request: sql<string>`'Document review'`.as('Request'),
          Pathway: s.pathways.title,
          Status: s.documentReviews.state,
          Created: s.documentReviews.createdAt,
        })
        .from(s.documentReviews)
        .innerJoin(s.plans, eq(s.plans.id, s.documentReviews.planId))
        .innerJoin(s.pathways, eq(s.pathways.id, s.plans.pathwayId))
        .where(eq(s.documentReviews.userId, id));
      const enquiries = db
        .select({
          Request: sql<string>`'Processing enquiry'`,
          Pathway: s.pathways.title,
          Status: sql<string>`CASE WHEN ${s.processingEnquiries.reply}='' THEN 'Awaiting reply' ELSE 'Answered' END`,
          Created: s.processingEnquiries.createdAt,
        })
        .from(s.processingEnquiries)
        .innerJoin(s.plans, eq(s.plans.id, s.processingEnquiries.planId))
        .innerJoin(s.pathways, eq(s.pathways.id, s.plans.pathwayId))
        .where(eq(s.plans.userId, id));
      const validations = db
        .select({
          Request: sql<string>`'Revalidation'`,
          Pathway: s.pathways.title,
          Status: sql<string>`CASE WHEN ${s.validationRequests.state}='open' AND ${s.validationRequests.reviewing}=1 THEN 'reviewing' ELSE ${s.validationRequests.state} END`,
          Created: s.validationRequests.createdAt,
        })
        .from(s.validationRequests)
        .innerJoin(s.pathways, eq(s.pathways.id, s.validationRequests.pathwayId))
        .where(eq(s.validationRequests.userId, id));
      const history = unionAll(reviews, enquiries, validations).as('history');
      return db
        .select()
        .from(history)
        .orderBy(
          desc(sql`datetime(${history.Created})`),
          history.Pathway,
          sql`${history.Request}`,
          history.Created,
          sql`${history.Status}`,
        )
        .limit(limit)
        .offset(offset)
        .all();
    }
  }
}
