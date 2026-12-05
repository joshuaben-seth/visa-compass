import type { ResearchCandidate, ResearchJobState } from '@shared/research.ts';
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

// ResearchJob's private SQLite storage, separate from D1.
export const researchJob = sqliteTable('job', {
  id: integer('id').primaryKey(),
  data: text('data', { mode: 'json' }).$type<ResearchJobState>(),
});

export const researchDrafts = sqliteTable('drafts', {
  key: text('key').primaryKey(),
  data: text('data', { mode: 'json' }).$type<ResearchCandidate>(),
});

export const researchEvents = sqliteTable('events', {
  at: integer('at'),
  message: text('message'),
});
