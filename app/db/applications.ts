import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  unique,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';
import { users } from './identity.ts';
import { pathwayUpdates, pathways } from './pathways.ts';

export const plans = sqliteTable(
  'plans',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    pathwayId: text('pathway_id')
      .notNull()
      .references(() => pathways.id),
    snapshot: text('snapshot').notNull(),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`),
    note: text('note')
      .notNull()
      .default(sql`('')`),
  },
  (table) => [
    unique('plans_user_id_pathway_id_unique').on(table.userId, table.pathwayId),
  ],
);

export const planChecks = sqliteTable(
  'plan_checks',
  {
    planId: text('plan_id')
      .notNull()
      .references(() => plans.id, { onDelete: 'cascade' }),
    itemId: text('item_id').notNull(),
  },
  (table) => [primaryKey({ columns: [table.planId, table.itemId] })],
);

export const documents = sqliteTable(
  'documents',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tag: text('tag'),
    planId: text('plan_id').references(() => plans.id, { onDelete: 'set null' }),
    itemId: text('item_id').notNull(),
    name: text('name').notNull(),
    mime: text('mime').notNull(),
    size: integer('size').notNull(),
    status: text('status')
      .notNull()
      .default(sql`('pending')`),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`),
  },
  (table) => [
    index('cleanup_documents')
      .on(table.createdAt)
      .where(sql`status IN ('pending','deleting')`),
    index('documents_by_plan').on(table.planId),
    index('documents_by_user_tag').on(table.userId, table.tag, table.status),
    check('documents_check_1', sql`status IN ('pending','ready','deleting')`),
  ],
);

export const readUpdates = sqliteTable(
  'read_updates',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    updateId: text('update_id')
      .notNull()
      .references(() => pathwayUpdates.id, { onDelete: 'cascade' }),
  },
  (table) => [primaryKey({ columns: [table.userId, table.updateId] })],
);

export const documentLinks = sqliteTable(
  'document_links',
  {
    planId: text('plan_id')
      .notNull()
      .references(() => plans.id, { onDelete: 'cascade' }),
    itemId: text('item_id').notNull(),
    documentId: text('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
  },
  (table) => [
    primaryKey({ columns: [table.planId, table.itemId, table.documentId] }),
    index('links_by_document').on(table.documentId, table.planId),
  ],
);

export const stepNotes = sqliteTable(
  'step_notes',
  {
    planId: text('plan_id')
      .notNull()
      .references(() => plans.id, { onDelete: 'cascade' }),
    itemId: text('item_id').notNull(),
    note: text('note').notNull(),
  },
  (table) => [primaryKey({ columns: [table.planId, table.itemId] })],
);

export const deletedDocumentObjects = sqliteTable('deleted_document_objects', {
  objectKey: text('object_key').primaryKey(),
});

export const documentReviews = sqliteTable(
  'document_reviews',
  {
    id: text('id').primaryKey(),
    planId: text('plan_id')
      .notNull()
      .references(() => plans.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    files: text('files').notNull(),
    feedback: text('feedback')
      .notNull()
      .default(sql`('{}')`),
    free: integer('free').notNull(),
    fee: text('fee').notNull(),
    currency: text('currency').notNull(),
    state: text('state').notNull(),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(CURRENT_TIMESTAMP)`),
  },
  (table) => [
    uniqueIndex('one_pending_document_review')
      .on(table.planId)
      .where(sql`state='queued'`),
    index('reviews_by_plan').on(table.planId, table.createdAt),
  ],
);

export const reviewJobs = sqliteTable(
  'review_jobs',
  {
    id: text('id').primaryKey(),
    reviewId: text('review_id')
      .notNull()
      .references(() => documentReviews.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(),
    requestedBy: text('requested_by').notNull(),
    state: text('state').notNull(),
    remoteId: text('remote_id'),
    pages: text('pages', { mode: 'json' }).$type<
      import('@shared/provider-types.ts').ReviewPage[]
    >(),
    report: text('report', { mode: 'json' }).$type<
      import('@shared/provider-types.ts').DocumentCheckResult
    >(),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [index('jobs_by_review').on(table.reviewId, table.createdAt)],
);

export const reviewSettings = sqliteTable(
  'review_settings',
  {
    id: integer('id').primaryKey(),
    allowance: integer('allowance').notNull(),
    repeatFee: text('repeat_fee'),
    fee: text('fee'),
    currency: text('currency').notNull(),
  },
  () => [check('review_settings_check_1', sql`id=1`)],
);

export const reviewUsage = sqliteTable(
  'review_usage',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    month: text('month').notNull(),
    free: integer('free').notNull(),
  },
  (table) => [index('monthly_review_usage').on(table.userId, table.month, table.free)],
);

export const processingEnquiries = sqliteTable('processing_enquiries', {
  planId: text('plan_id')
    .primaryKey()
    .references(() => plans.id, { onDelete: 'cascade' }),
  message: text('message').notNull(),
  reply: text('reply')
    .notNull()
    .default(sql`('')`),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(CURRENT_TIMESTAMP)`),
});
