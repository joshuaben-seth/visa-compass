import { sqliteTable, text } from 'drizzle-orm/sqlite-core';

// Owned by scripts/migrations.ts, excluded from generated application DDL.
export const schemaMigrations = sqliteTable('schema_migrations', {
  name: text('name').primaryKey(),
});
