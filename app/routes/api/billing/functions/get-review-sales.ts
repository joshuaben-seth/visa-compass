import { billingMode } from '@/routes/api/billing/helpers/access.ts';
import { endpoint } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import { serviceOrders } from '@db/schema.ts';
import { and, count, countDistinct, eq, isNotNull, sql } from 'drizzle-orm';

export const getReviewSales = endpoint({ admin: 'billing' }, async ({ env }) => {
  const mode = billingMode(env);
  const currency = sql<string>`json_extract(${serviceOrders.quote}, '$.currency')`;
  const sales = await database(env.DB)
    .select({
      currency,
      checks: count(),
      buyers: countDistinct(serviceOrders.userId),
      repeats: sql<number>`count(*) filter (where json_extract(${serviceOrders.quote}, '$.repeat') = 1)`,
      gross: sql<number>`sum(json_extract(${serviceOrders.quote}, '$.total'))`,
    })
    .from(serviceOrders)
    .where(
      and(
        eq(serviceOrders.mode, mode),
        eq(serviceOrders.service, 'staff'),
        eq(serviceOrders.state, 'complete'),
        isNotNull(serviceOrders.chargeId),
      ),
    )
    .groupBy(currency)
    .orderBy(currency)
    .all();
  return { mode, sales };
});
