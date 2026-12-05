import { endpoint } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import { billingMarkets, billingPrices } from '@db/schema.ts';
import { eq } from 'drizzle-orm';
export const listBillingPrices = endpoint({ admin: 'billing' }, async ({ env }) =>
  database(env.DB)
    .select({
      id: billingPrices.id,
      amount: billingPrices.amount,
      currency: billingPrices.currency,
      country: billingMarkets.country,
    })
    .from(billingMarkets)
    .innerJoin(billingPrices, eq(billingPrices.id, billingMarkets.priceId))
    .orderBy(billingMarkets.country)
    .all(),
);
