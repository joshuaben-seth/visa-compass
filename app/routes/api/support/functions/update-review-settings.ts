import { HttpError, json } from '@/routes/api/shared/http.ts';
import { endpoint, payload } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
const requestSchema = z.object({ fee: z.string(), currency: z.string() });
export const updateReviewSettings = endpoint(
  { admin: 'support' },
  async ({ request, env }) => {
    const { fee, currency } = await payload(request, requestSchema);
    if (!Intl.supportedValuesOf('currency').includes(currency))
      throw new HttpError(400, 'Choose a supported currency.');
    const digits =
      new Intl.NumberFormat('en', {
        style: 'currency',
        currency,
      }).resolvedOptions().maximumFractionDigits ?? 2;
    if (
      fee !== '' &&
      (typeof fee !== 'string' ||
        !/^\d{1,8}(?:\.\d{1,3})?$/.test(fee) ||
        Number(fee) <= 0 ||
        (fee.split('.')[1]?.length || 0) > digits)
    )
      throw new HttpError(
        400,
        'Enter a positive price in the selected currency or leave it empty.',
      );
    await database(env.DB)
      .update(schema.reviewSettings)
      .set({
        allowance: 0,
        fee: fee === '' ? null : Number(fee).toFixed(digits),
        currency: currency,
      })
      .where(eq(schema.reviewSettings.id, 1))
      .run();
    return json({ saved: true });
  },
);
