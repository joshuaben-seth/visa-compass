import { integer, sqliteTable } from 'drizzle-orm/sqlite-core';

// ActionLimits' private SQLite storage, separate from D1.
export const actionQuota = sqliteTable('quota', {
  id: integer('id').primaryKey(),
  used: integer('used').notNull(),
  expires: integer('expires').notNull(),
});
