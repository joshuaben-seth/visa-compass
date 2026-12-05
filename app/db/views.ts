import { integer, sqliteView, text } from 'drizzle-orm/sqlite-core';

// Installed by 0026_provider_services.sql. Keep view SQL in custom migrations.
export const currentVisaSources = sqliteView('current_visa_sources', {
  provider: text('provider').notNull(),
  run: text('run').notNull(),
  externalId: text('external_id').notNull(),
  pathwayId: text('pathway_id').notNull(),
  payload: text('payload').notNull(),
  expires: text('expires').notNull(),
  needsMapping: integer('needs_mapping').notNull(),
  enabled: integer('enabled').notNull(),
  checkedAt: text('checked_at'),
}).existing();

export const visiblePathways = sqliteView('visible_pathways', {
  id: text('id').notNull(),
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
  published: integer('published').notNull(),
  reviewedOn: text('reviewed_on').notNull(),
  revision: integer('revision').notNull(),
  archived: integer('archived').notNull(),
  aiEnabled: integer('ai_enabled').notNull(),
  aiValidatedAt: text('ai_validated_at'),
  aiValidatedRevision: integer('ai_validated_revision'),
  aiCheckedAt: text('ai_checked_at'),
  aiStatus: text('ai_status'),
  facts: text('facts').notNull(),
  researchEvidence: text('research_evidence'),
  imageId: text('image_id'),
  passportCountries: text('passport_countries').notNull(),
  imported: integer('imported').notNull(),
  importVersion: text('import_version'),
  editorOverride: integer('editor_override').notNull(),
}).existing();
