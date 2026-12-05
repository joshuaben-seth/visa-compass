import { HttpError, json } from '@/routes/api/shared/http.ts';
import { endpoint } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import { catalogueRunChanges, catalogueRuns } from '@db/schema.ts';
import { asc, count, eq } from 'drizzle-orm';
import { historyPage, historyPageSize } from '../helpers/history-pagination.ts';

export const getCatalogueRun = endpoint(
  { admin: 'providers' },
  async ({ env, params, url }) => {
    const db = database(env.DB);
    const run = await db
      .select()
      .from(catalogueRuns)
      .where(eq(catalogueRuns.id, params.runId ?? ''))
      .get();
    if (!run) throw new HttpError(404, 'Catalogue refresh run not found.');
    const page = historyPage(url);
    const [items, totals] = await db.batch([
      db
        .select()
        .from(catalogueRunChanges)
        .where(eq(catalogueRunChanges.run, run.id))
        .orderBy(asc(catalogueRunChanges.externalId))
        .limit(historyPageSize + 1)
        .offset((page - 1) * historyPageSize),
      db
        .select({ kind: catalogueRunChanges.kind, total: count() })
        .from(catalogueRunChanges)
        .where(eq(catalogueRunChanges.run, run.id))
        .groupBy(catalogueRunChanges.kind),
    ]);
    return json({
      run,
      page,
      items: items.slice(0, historyPageSize),
      totals,
      hasMore: items.length > historyPageSize,
    });
  },
);
