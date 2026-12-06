import { endpoint, payload } from '@/routes/api/shared/index.ts';
import { HttpError, json } from '@/routes/api/shared/http.ts';
import { database } from '@db/client.ts';
import { billingMarkets } from '@db/schema.ts';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';

export const removeBillingPrice = endpoint(
  { admin: 'billing' },
  async ({ request, env }) => {
    const input = await payload(
      request,
      z.object({
        country: z.string().regex(/^(?:[A-Z]{2}|\*)$/),
        priceId: z.string().min(1).max(100),
      }),
    );
    const result = await database(env.DB)
      .delete(billingMarkets)
      .where(
        and(
          eq(billingMarkets.country, input.country),
          eq(billingMarkets.priceId, input.priceId),
        ),
      )
      .run();
    if (!result.meta.changes)
      throw new HttpError(
        409,
        'This price changed. Reload the page before removing it.',
      );
    return json({ removed: true });
  },
);
