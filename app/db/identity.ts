import { sql } from 'drizzle-orm';
import {
  blob,
  check,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  unique,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';
import { documents } from './applications.ts';
import { pathways } from './pathways.ts';

export const users = sqliteTable(
  'users',
  {
    id: text('id').primaryKey(),
    googleSub: text('google_sub'),
    email: text('email').notNull(),
    name: text('name').notNull(),
    role: text('role')
      .notNull()
      .default(sql`('member')`),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`),
    freeApplication: text('free_application'),
    researchModel: text('research_model'),
    reviewVersion: text('review_version'),
    chosenName: integer('chosen_name')
      .notNull()
      .default(sql`(0)`),
    googlePhoto: text('google_photo'),
  },
  (table) => [
    index('users_by_registration').on(sql`created_at DESC`, table.id),
    uniqueIndex('verified_email')
      .on(sql`lower(email)`)
      .where(sql`email <> ''`),
    unique('users_google_sub_unique').on(table.googleSub),
    check('users_check_1', sql`role IN ('member','admin')`),
  ],
);

export const sessions = sqliteTable(
  'sessions',
  {
    digest: text('digest').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: integer('expires_at').notNull(),
    verifiedEmail: text('verified_email'),
  },
  (table) => [index('sessions_expiration').on(table.expiresAt)],
);

export const passkeyAccounts = sqliteTable(
  'passkey_accounts',
  {
    handle: text('handle').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    credentialId: text('credential_id').notNull(),
    publicKey: text('public_key').notNull(),
    counter: integer('counter').notNull(),
  },
  (table) => [
    unique('passkey_accounts_credential_id_unique').on(table.credentialId),
    unique('passkey_accounts_user_id_unique').on(table.userId),
  ],
);

export const authChallenges = sqliteTable(
  'auth_challenges',
  {
    digest: text('digest').primaryKey(),
    kind: text('kind').notNull(),
    payload: text('payload').notNull(),
    expiresAt: integer('expires_at').notNull(),
  },
  (table) => [index('challenges_expiration').on(table.expiresAt)],
);

export const policyAcceptances = sqliteTable(
  'policy_acceptances',
  {
    subject: text('subject').notNull(),
    policy: text('policy').notNull(),
    version: text('version').notNull(),
    acceptedAt: text('accepted_at')
      .notNull()
      .default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`),
  },
  (table) => [primaryKey({ columns: [table.subject, table.policy, table.version] })],
);

export const memberPassports = sqliteTable(
  'member_passports',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    countryCode: text('country_code').notNull(),
    documentId: text('document_id').references(() => documents.id, {
      onDelete: 'set null',
    }),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.countryCode] }),
    uniqueIndex('passport_document')
      .on(table.documentId)
      .where(sql`document_id IS NOT NULL`),
  ],
);

export const memberPathwayHistory = sqliteTable(
  'member_pathway_history',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    pathwayId: text('pathway_id')
      .notNull()
      .references(() => pathways.id, { onDelete: 'cascade' }),
    lastViewed: integer('last_viewed').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.pathwayId] }),
    index('recent_member_pathways').on(table.userId, sql`last_viewed DESC`),
  ],
);

export const memberAvatars = sqliteTable(
  'member_avatars',
  {
    userId: text('user_id')
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    objectKey: text('object_key').notNull(),
    source: text('source').notNull(),
  },
  (table) => [
    unique('member_avatars_object_key_unique').on(table.objectKey),
    check('member_avatars_check_1', sql`source IN ('upload','google')`),
  ],
);

export const profilePhotos = sqliteTable('profile_photos', {
  userId: text('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  jpeg: blob('jpeg', { mode: 'buffer' }).notNull(),
});

export const pendingAvatarObjects = sqliteTable(
  'pending_avatar_objects',
  {
    objectKey: text('object_key').primaryKey(),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [index('pending_avatars_by_time').on(table.createdAt)],
);
