import type { PublicationReview } from '@shared/publication.ts';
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
} from 'drizzle-orm/sqlite-core';

export const enabledCountries = sqliteTable('enabled_countries', {
  code: text('code').primaryKey(),
});

export const pathways = sqliteTable(
  'pathways',
  {
    id: text('id').primaryKey(),
    country: text('country').notNull(),
    countryCode: text('country_code').notNull(),
    title: text('title').notNull(),
    category: text('category').notNull(),
    summary: text('summary').notNull(),
    eligibility: text('eligibility').notNull(),
    requirements: text('requirements').notNull(),
    source: text('source').notNull(),
    fees: text('fees').notNull(),
    timing: text('timing').notNull(),
    published: integer('published')
      .notNull()
      .default(sql`(0)`),
    reviewedOn: text('reviewed_on').notNull(),
    revision: integer('revision')
      .notNull()
      .default(sql`(1)`),
    archived: integer('archived')
      .notNull()
      .default(sql`(0)`),
    aiEnabled: integer('ai_enabled')
      .notNull()
      .default(sql`(0)`),
    aiValidatedAt: text('ai_validated_at'),
    aiValidatedRevision: integer('ai_validated_revision'),
    aiCheckedAt: text('ai_checked_at'),
    aiStatus: text('ai_status'),
    facts: text('facts')
      .notNull()
      .default(sql`('{}')`),
    researchEvidence: text('research_evidence'),
    imageId: text('image_id').references(() => pathwayImages.id),
    passportCountries: text('passport_countries')
      .notNull()
      .default(sql`('[]')`),
    imported: integer('imported')
      .notNull()
      .default(sql`(0)`),
    importVersion: text('import_version'),
    directoryOverview: text('directory_overview', { mode: 'json' }).$type<{
      text?: string;
      version: string;
      nextAt: number;
    }>(),
    publicationReview: text('publication_review', {
      mode: 'json',
    }).$type<PublicationReview>(),
    editorOverride: integer('editor_override')
      .notNull()
      .default(sql`(0)`),
  },
  (table) => [
    index('published_cards')
      .on(table.country, table.title)
      .where(sql`published=1 AND archived=0`),
    check(
      'pathways_check_1',
      sql`category IN ('Study','Work','Visit','Digital nomad','Residency','Citizenship')`,
    ),
    check('pathways_check_2', sql`published IN (0,1)`),
    check('pathways_check_3', sql`archived IN (0,1)`),
    check('pathways_check_4', sql`ai_enabled IN (0,1)`),
  ],
);

export const pathwayUpdates = sqliteTable(
  'pathway_updates',
  {
    id: text('id').primaryKey(),
    pathwayId: text('pathway_id')
      .notNull()
      .references(() => pathways.id),
    revision: integer('revision').notNull(),
    note: text('note').notNull(),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`),
  },
  (table) => [
    unique('pathway_updates_pathway_id_revision_unique').on(
      table.pathwayId,
      table.revision,
    ),
  ],
);

export const countries = sqliteTable(
  'countries',
  {
    code: text('code').primaryKey(),
    name: text('name').notNull(),
    active: integer('active')
      .notNull()
      .default(sql`(1)`),
  },
  () => [check('countries_check_1', sql`active IN (0,1)`)],
);

export const pathwayImages = sqliteTable(
  'pathway_images',
  {
    id: text('id').primaryKey(),
    content: blob('content', { mode: 'buffer' }).notNull(),
  },
  (table) => [
    index('legacy_pathway_images')
      .on(table.id)
      .where(sql`length(content)>0`),
  ],
);

export const directoryVersion = sqliteTable(
  'directory_version',
  {
    id: integer('id').primaryKey(),
    token: text('token').notNull(),
  },
  () => [check('directory_version_check_1', sql`id=1`)],
);

export const pathwayViews = sqliteTable(
  'pathway_views',
  {
    viewer: text('viewer').notNull(),
    pathwayId: text('pathway_id').notNull(),
    opened: integer('opened').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.viewer, table.pathwayId] }),
    index('views_by_time').on(table.viewer, table.opened),
  ],
);
