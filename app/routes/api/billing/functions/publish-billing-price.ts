import { quote } from '@/routes/api/billing/helpers/subscriptions.ts';
import { HttpError, json } from '@/routes/api/shared/http.ts';
import { payload } from '@/routes/api/shared/index.ts';
import { endpoint } from '@/routes/api/shared/request.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import countryCatalog from '@shared/countries.json';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
const requestSchema = z.object({
  countries: z.union([z.string(), z.array(z.string())]),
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
    if (!countries.includes('*') && !(await quote(env, '*')))
      throw new HttpError(409, 'Publish the default USD price first.');
    const id = crypto.randomUUID();
    await database(env.DB).batch([
      database(env.DB)
        .insert(schema.billingPrices)
        .values({ id: id, currency: currency, amount: Number(amount).toFixed(digits) }),
      ...countries.map((code) =>
        database(env.DB)
          .insert(schema.billingMarkets)
          .values({ country: code, priceId: id })
          .onConflictDoUpdate({
            target: [schema.billingMarkets.country],
            set: { priceId: sql`excluded.price_id` },
          }),
      ),
    ]);
    return json({ id }, 201);
  },
);
