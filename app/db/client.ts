import { drizzle } from 'drizzle-orm/d1';
import * as schema from './schema.ts';

/** Create a client for the current request's D1 binding. */
export function database(binding: D1Database) {
  return drizzle(binding, { schema });
}

export type Database = ReturnType<typeof database>;
