import { sql } from 'drizzle-orm';
import { index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const welcomeResponses = sqliteTable('welcome_responses', {
  browserKey: text('browser_key').primaryKey(),
  purpose: text('purpose'),
  countries: text('countries').notNull(),
  timing: text('timing'),
  budget: text('budget'),
});

export const analyticsMilestones = sqliteTable(
  'analytics_milestones',
  {
    event: text('event').notNull(),
    milestoneId: text('milestone_id').notNull(),
    userId: text('user_id').notNull(),
    properties: text('properties')
      .notNull()
      .default(sql`('{}')`),
    occurred: integer('occurred')
      .notNull()
      .default(sql`(unixepoch())`),
    delivered: integer('delivered')
      .notNull()
      .default(sql`(0)`),
  },
  (table) => [
    primaryKey({ columns: [table.event, table.milestoneId] }),
    index('analytics_pending')
      .on(table.occurred)
      .where(sql`delivered=0`),
  ],
);
