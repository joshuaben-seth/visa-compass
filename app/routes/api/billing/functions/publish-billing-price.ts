import { HttpError, json } from '@/routes/api/shared/http.ts';
import { payload } from '@/routes/api/shared/index.ts';
import { endpoint } from '@/routes/api/shared/request.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import countryCatalog from '@shared/countries.json';
import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
const requestSchema = z.object({
  countries: z.union([z.string(), z.array(z.string())]),
  expectedPriceId: z.string().min(1).max(100).optional(),
  currency: z.string(),
  amount: z.union([z.string(), z.number()]),
});
export const publishBillingPrice = endpoint(
  { admin: 'billing' },
  async ({ request, env }) => {
    const input = await payload(request, requestSchema);
    const countries = [
      ...new Set(
        String(input.countries || '')
          .toUpperCase()
          .trim()
          .split(/[\s,]+/),
      ),
    ];
    const currency = String(input.currency || '').toUpperCase();
    if (
      !countries.length ||
      countries.length > 100 ||
      countries.some(
        (code) =>
          code !== '*' && !countryCatalog.some((country) => country.code === code),
      )
    )
      throw new HttpError(400, 'Choose a listed country or the default market.');
    if (
      !Intl.supportedValuesOf('currency').includes(currency) ||
      (countries.includes('*') && currency !== 'USD')
    )
      throw new HttpError(
        400,
        'Choose a valid currency. The default price must use USD.',
      );
    const digits =
      new Intl.NumberFormat('en', {
        style: 'currency',
        currency,
      }).resolvedOptions().maximumFractionDigits ?? 2;
    const amount = String(input.amount);
    if (
      !/^\d{1,8}(?:\.\d{1,3})?$/.test(amount) ||
      Number(amount) <= 0 ||
      (amount.split('.')[1]?.length || 0) > digits
    )
      throw new HttpError(400, 'Enter a positive price at the currency’s precision.');
    const id = crypto.randomUUID();
    const db = database(env.DB);
    const values = { id, currency, amount: Number(amount).toFixed(digits) };
    if (input.expectedPriceId) {
      if (countries.length !== 1)
        throw new HttpError(400, 'Edit one country price at a time.');
      const current = and(
        eq(schema.billingMarkets.country, countries[0]),
        eq(schema.billingMarkets.priceId, input.expectedPriceId),
      );
      const results = await db.batch([
        db.insert(schema.billingPrices).select(
          db
            .select({
              id: sql<string>`${values.id}`.as('id'),
              currency: sql<string>`${values.currency}`.as('currency'),
              amount: sql<string>`${values.amount}`.as('amount'),
            })
            .from(schema.billingMarkets)
            .where(current),
        ),
        db.update(schema.billingMarkets).set({ priceId: id }).where(current),
      ]);
      if (!results[1].meta.changes)
        throw new HttpError(409, 'This price changed. Reload the page before saving.');
    } else {
      await db.batch([
        db.insert(schema.billingPrices).values(values),
        ...countries.map((code) =>
          db
            .insert(schema.billingMarkets)
            .values({ country: code, priceId: id })
            .onConflictDoUpdate({
              target: [schema.billingMarkets.country],
              set: { priceId: sql`excluded.price_id` },
            }),
        ),
      ]);
    }
    return json({ id }, 201);
  },
);
