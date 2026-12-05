import { database } from '@db/client.ts';
import { documents } from '@db/schema.ts';
import type { Env } from '@workers/env.ts';
import { and, eq, inArray } from 'drizzle-orm';
export function ownedDocument(env: Env, userId: string, id: string) {
  return database(env.DB)
    .select()
    .from(documents)
    .where(
      and(
        eq(documents.id, id),
        eq(documents.userId, userId),
        inArray(documents.status, ['ready', 'deleting']),
      ),
    )
    .get();
}
