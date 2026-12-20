import { generateDirectoryOverviews } from '@/routes/api/pathways/helpers/directory-overviews.ts';
import { advancePublicationQueue } from '@/routes/api/pathways/helpers/publication-queue.ts';
import { beginImports } from './catalogue.ts';
import { catalogueProviderIds } from './visa-data-providers/index.ts';
import { database } from '@db/client.ts';
import { visaProviders } from '@db/schema.ts';
import { and, eq, inArray } from 'drizzle-orm';
import type { Env } from '@workers/env.ts';

export async function refreshVisaCatalogue(env: Env) {
  const enabledProvider = await database(env.DB)
    .select({ id: visaProviders.id })
    .from(visaProviders)
    .where(
      and(
        eq(visaProviders.enabled, 1),
        inArray(visaProviders.id, catalogueProviderIds),
      ),
    )
    .get();
  if (!enabledProvider) return;

  await Promise.all([
    beginImports(env, undefined, true),
    advancePublicationQueue(env),
    generateDirectoryOverviews(env),
  ]);
}
