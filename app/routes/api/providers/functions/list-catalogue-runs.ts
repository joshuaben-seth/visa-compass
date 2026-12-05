import { json } from '@/routes/api/shared/http.ts';
import { endpoint } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import { catalogueRuns } from '@db/schema.ts';
import { desc, eq } from 'drizzle-orm';
import { historyPage, historyPageSize } from '../helpers/history-pagination.ts';
import { catalogueProviderIds } from '../helpers/visa-data-providers/index.ts';

export const listCatalogueRuns = endpoint(
  { admin: 'providers' },
  async ({ env, url }) => {
    const requestedProvider = url.searchParams.get('provider') ?? '';
    const provider = catalogueProviderIds.includes(requestedProvider)
      ? requestedProvider
      : '';
    const page = historyPage(url);
    const items = await database(env.DB)
      .select()
      .from(catalogueRuns)
      .where(provider ? eq(catalogueRuns.provider, provider) : undefined)
      .orderBy(desc(catalogueRuns.createdAt), desc(catalogueRuns.id))
      .limit(historyPageSize + 1)
      .offset((page - 1) * historyPageSize)
      .all();
    return json({
      providers: catalogueProviderIds,
      provider,
      page,
      items: items.slice(0, historyPageSize),
      hasMore: items.length > historyPageSize,
    });
  },
);
