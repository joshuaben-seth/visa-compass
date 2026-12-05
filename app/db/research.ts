import { sql } from 'drizzle-orm';
import { check, integer, sqliteTable, text, unique } from 'drizzle-orm/sqlite-core';
import { pathways } from './pathways.ts';

export const aiValidationRuns = sqliteTable(
  'ai_validation_runs',
  {
    id: text('id').primaryKey(),
    pathwayId: text('pathway_id')
      .notNull()
      .references(() => pathways.id),
    revision: integer('revision').notNull(),
    campaign: text('campaign').notNull(),
    status: text('status').notNull(),
    detail: text('detail'),
    source: text('source'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`),
    finishedAt: text('finished_at'),
  },
  (table) => [
    unique('ai_validation_runs_pathway_id_campaign_unique').on(
      table.pathwayId,
      table.campaign,
    ),
    check(
      'ai_validation_runs_check_1',
      sql`status IN ('queued','verified','changes','inconclusive','failed','skipped')`,
    ),
  ],
);
