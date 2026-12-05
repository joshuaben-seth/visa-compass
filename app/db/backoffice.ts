import { sql } from 'drizzle-orm';
import {
  check,
  customType,
  index,
  integer,
  sqliteTable,
  text,
  unique,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';
import { users } from './identity.ts';
import { pathways } from './pathways.ts';

export const validationRequests = sqliteTable(
  'validation_requests',
  {
    id: text('id').primaryKey(),
    pathwayId: text('pathway_id')
      .notNull()
      .references(() => pathways.id),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    reason: text('reason').notNull(),
    state: text('state')
      .notNull()
      .default(sql`('open')`),
    staffNote: text('staff_note'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`),
    closedAt: text('closed_at'),
    reviewing: integer('reviewing')
      .notNull()
      .default(sql`(0)`),
    reply: text('reply')
      .notNull()
      .default(sql`('')`),
    seen: integer('seen')
      .notNull()
      .default(sql`(0)`),
  },
  (table) => [
    index('reviews_by_pathway_owner').on(table.pathwayId, table.userId),
    index('validation_request_owner').on(table.userId, sql`created_at DESC`),
    uniqueIndex('one_open_validation')
      .on(table.pathwayId, table.userId)
      .where(sql`state = 'open'`),
    check('validation_requests_check_1', sql`state IN ('open','resolved','dismissed')`),
  ],
);

export const staffInvites = sqliteTable(
  'staff_invites',
  {
    digest: text('digest').primaryKey(),
    email: text('email').notNull(),
    sentBy: text('sent_by')
      .notNull()
      .references(() => users.id),
    expiresAt: integer('expires_at').notNull(),
    redeemedBy: text('redeemed_by').references(() => users.id),
    revoked: integer('revoked')
      .notNull()
      .default(sql`(0)`),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`),
    ownerIssued: integer('owner_issued')
      .notNull()
      .default(sql`(0)`),
    pages: text('pages')
      .notNull()
      .default(sql`('[]')`),
  },
  () => [check('staff_invites_check_1', sql`revoked IN (0,1)`)],
);

const caseInsensitiveText = customType<{ data: string }>({
  dataType: () => 'text COLLATE NOCASE',
});

export const backofficeAdmins = sqliteTable(
  'backoffice_admins',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    email: caseInsensitiveText('email').notNull(),
    owner: integer('owner')
      .notNull()
      .default(sql`(0)`),
    pages: text('pages')
      .notNull()
      .default(sql`('[]')`),
  },
  (table) => [
    uniqueIndex('sole_backoffice_owner')
      .on(table.owner)
      .where(sql`owner=1`),
    unique('backoffice_admins_email_unique').on(table.email),
    check('backoffice_admins_check_1', sql`owner IN (0,1)`),
  ],
);

export const adminActions = sqliteTable(
  'admin_actions',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`),
    actorId: text('actor_id').notNull(),
    actorEmail: text('actor_email').notNull(),
    module: text('module').notNull(),
    action: text('action').notNull(),
    target: text('target').notNull(),
    status: integer('status'),
  },
  (table) => [
    index('admin_actions_actor_module').on(table.actorId, table.module, sql`id DESC`),
    index('admin_actions_actor').on(table.actorId, sql`id DESC`),
    index('admin_actions_module').on(table.module, sql`id DESC`),
  ],
);
