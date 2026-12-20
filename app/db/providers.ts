import type { ChecklistItem } from '@shared/types.ts';
import { sql } from 'drizzle-orm';
import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  unique,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';
import { users } from './identity.ts';
import { pathways } from './pathways.ts';

export const visaProviders = sqliteTable('visa_providers', {
  id: text('id').primaryKey(),
  enabled: integer('enabled')
    .notNull()
    .default(sql`(0)`),
  purposes: text('purposes', { mode: 'json' })
    .$type<string[]>()
    .notNull()
    .default(
      sql`('["Study","Work","Visit","Digital nomad","Residency","Citizenship"]')`,
    ),
  ttlDays: integer('ttl_days')
    .notNull()
    .default(sql`(2)`),
  refreshCount: integer('refresh_count').notNull().default(1),
  refreshPeriod: text('refresh_period', { enum: ['day', 'week'] })
    .notNull()
    .default('day'),
  checklistModel: text('checklist_model'),
  nextImportAt: integer('next_import_at').notNull().default(0),
  activeRun: text('active_run'),
  checkedAt: text('checked_at'),
  lastError: text('last_error'),
  runId: text('run_id'),
  cursor: text('cursor'),
  leaseUntil: integer('lease_until').default(sql`(0)`),
});

export const visaSources = sqliteTable(
  'visa_sources',
  {
    provider: text('provider')
      .notNull()
      .references(() => visaProviders.id),
    run: text('run').notNull(),
    externalId: text('external_id').notNull(),
    pathwayId: text('pathway_id')
      .notNull()
      .references(() => pathways.id),
    payload: text('payload').notNull(),
    checklist: text('checklist', { mode: 'json' }).$type<{
      key: string;
      checkedAt: number;
      items: ChecklistItem[];
    }>(),
    expires: text('expires').notNull(),
    needsMapping: integer('needs_mapping')
      .notNull()
      .default(sql`(0)`),
  },
  (table) => [
    primaryKey({ columns: [table.provider, table.run, table.externalId] }),
    index('visa_sources_route').on(
      table.pathwayId,
      table.provider,
      table.run,
      table.expires,
    ),
  ],
);

export const visaAliases = sqliteTable(
  'visa_aliases',
  {
    provider: text('provider').notNull(),
    externalId: text('external_id').notNull(),
    pathwayId: text('pathway_id')
      .notNull()
      .references(() => pathways.id),
  },
  (table) => [primaryKey({ columns: [table.provider, table.externalId] })],
);

export const serviceDefaults = sqliteTable('service_defaults', {
  service: text('service').primaryKey(),
  mode: text('mode')
    .notNull()
    .default(sql`('percent')`),
  markup: text('markup')
    .notNull()
    .default(sql`('0')`),
  currency: text('currency')
    .notNull()
    .default(sql`('USD')`),
});

export const visaOffers = sqliteTable(
  'visa_offers',
  {
    id: text('id').primaryKey(),
    pathwayId: text('pathway_id')
      .notNull()
      .references(() => pathways.id),
    service: text('service')
      .notNull()
      .references(() => serviceDefaults.service),
    route: text('route').notNull(),
    enabled: integer('enabled').notNull(),
    currency: text('currency').notNull(),
    supplier: text('supplier').notNull(),
    government: text('government').notNull(),
    costReference: text('cost_reference')
      .notNull()
      .default(sql`('')`),
    verifiedAt: text('verified_at'),
    expires: text('expires').notNull(),
    markupMode: text('markup_mode'),
    recheckPrice: text('recheck_price'),
    markup: text('markup'),
  },
  (table) => [
    unique('visa_offers_pathway_id_service_unique').on(table.pathwayId, table.service),
  ],
);

export const serviceOrders = sqliteTable(
  'service_orders',
  {
    id: text('id').primaryKey(),
    planId: text('plan_id').notNull(),
    userId: text('user_id').notNull(),
    mode: text('mode').notNull(),
    service: text('service').notNull(),
    offerId: text('offer_id'),
    quote: text('quote').notNull(),
    selection: text('selection').notNull(),
    expires: integer('expires').notNull(),
    created: integer('created').notNull(),
    state: text('state')
      .notNull()
      .default(sql`('quoted')`),
    paymentRoute: text('payment_route'),
    checkoutId: text('checkout_id'),
    checkoutUrl: text('checkout_url'),
    chargeId: text('charge_id'),
    remoteId: text('remote_id'),
    actionUrl: text('action_url'),
    result: text('result'),
    leaseUntil: integer('lease_until')
      .notNull()
      .default(sql`(0)`),
    nextCheck: integer('next_check')
      .notNull()
      .default(sql`(0)`),
    reason: text('reason'),
    invalidated: integer('invalidated'),
    intakeStarted: integer('intake_started'),
    adjustment: text('adjustment'),
    submittedAt: integer('submitted_at'),
    attempts: integer('attempts')
      .notNull()
      .default(sql`(0)`),
    pdfRemoved: integer('pdf_removed')
      .notNull()
      .default(sql`(0)`),
  },
  (table) => [
    uniqueIndex('one_completed_filing')
      .on(table.mode, table.planId)
      .where(sql`service='filing' AND state='complete'`),
    uniqueIndex('one_open_service')
      .on(table.mode, table.planId, table.service)
      .where(
        sql`state IN ('quoted','checkout','paid','working','staff_queue','applicant','awaiting_funds','reconciling','attention','fee_due','extra_fee')`,
      ),
    index('service_history').on(table.userId, table.planId, table.created),
    index('service_work').on(table.mode, table.state, table.nextCheck),
    uniqueIndex('service_checkout').on(table.mode, table.checkoutId),
  ],
);

export const serviceRefunds = sqliteTable(
  'service_refunds',
  {
    mode: text('mode').notNull(),
    chargeId: text('charge_id').notNull(),
    orderId: text('order_id')
      .notNull()
      .references(() => serviceOrders.id),
    state: text('state')
      .notNull()
      .default(sql`('pending')`),
    remoteId: text('remote_id'),
    reference: text('reference'),
    amount: text('amount'),
    nextAttempt: integer('next_attempt')
      .notNull()
      .default(sql`(0)`),
    attempts: integer('attempts')
      .notNull()
      .default(sql`(0)`),
  },
  (table) => [primaryKey({ columns: [table.mode, table.chargeId] })],
);

export const filingReservations = sqliteTable('filing_reservations', {
  orderId: text('order_id')
    .primaryKey()
    .references(() => serviceOrders.id),
  currency: text('currency').notNull(),
  reserved: text('reserved').notNull(),
  walletHold: text('wallet_hold'),
  walletCurrency: text('wallet_currency'),
  walletState: text('wallet_state'),
  settled: text('settled'),
  state: text('state')
    .notNull()
    .default(sql`('reserved')`),
});

export const eligibilityProfiles = sqliteTable('eligibility_profiles', {
  userId: text('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  answers: text('answers').notNull(),
});

export const filingEvents = sqliteTable('filing_events', {
  id: text('id').primaryKey(),
});

export const catalogueRuns = sqliteTable(
  'catalogue_runs',
  {
    id: text('id').primaryKey(),
    provider: text('provider')
      .notNull()
      .references(() => visaProviders.id),
    trigger: text('trigger', {
      enum: ['manual', 'scheduled', 'settings', 'mapping', 'legacy'],
    }).notNull(),
    status: text('status', {
      enum: ['queued', 'running', 'retrying', 'succeeded', 'failed', 'cancelled'],
    }).notNull(),
    createdAt: integer('created_at').notNull(),
    startedAt: integer('started_at'),
    finishedAt: integer('finished_at'),
    pages: integer('pages').notNull().default(0),
    retries: integer('retries').notNull().default(0),
    lastRetry: text('last_retry'),
    retryAt: integer('retry_at'),
    reason: text('reason'),
    records: integer('records'),
    checklistModel: text('checklist_model'),
    checklistItems: integer('checklist_items').notNull().default(0),
    checklistFailures: integer('checklist_failures').notNull().default(0),
    checklistIssue: text('checklist_issue'),
  },
  (table) => [index('catalogue_runs_created').on(table.createdAt, table.id)],
);

export const catalogueRunChanges = sqliteTable(
  'catalogue_run_changes',
  {
    run: text('run')
      .notNull()
      .references(() => catalogueRuns.id, { onDelete: 'cascade' }),
    externalId: text('external_id').notNull(),
    kind: text('kind', { enum: ['added', 'updated', 'removed'] }).notNull(),
    pathwayId: text('pathway_id').notNull(),
    title: text('title').notNull(),
    country: text('country').notNull(),
    fields: text('fields', { mode: 'json' }).$type<string[]>().notNull(),
  },
  (table) => [primaryKey({ columns: [table.run, table.externalId] })],
);
