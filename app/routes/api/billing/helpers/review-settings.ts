import { HttpError, json } from '@/routes/api/shared/http.ts';
import { payload } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { minor, decimal } from '@/routes/api/billing/helpers/money.ts';
const requestSchema = z.object({
  fee: z.string(),
  repeatFee: z.string().default(''),
  currency: z.string(),
});
import type { Env } from '@workers/env.ts';

export async function saveReviewSettings(request: Request, env: Env) {
  const { fee, currency, repeatFee } = await payload(request, requestSchema);
  const first = fee ? minor(fee, currency) : null;
  const repeat = repeatFee ? minor(repeatFee, currency) : null;
  if (!Intl.supportedValuesOf('currency').includes(currency) || first === 0)
    throw new HttpError(
      400,
      'Choose a currency and enter a positive price or leave it empty.',
    );
  if (repeat !== null && (!first || !repeat || repeat > first))
    throw new HttpError(
      400,
      'Enter a positive repeat price no higher than the first review price.',
    );
  await database(env.DB)
    .update(schema.reviewSettings)
    .set({
      allowance: 0,
      fee: first ? decimal(first, currency) : null,
      repeatFee: repeat ? decimal(repeat, currency) : null,
      currency: currency,
    })
    .where(eq(schema.reviewSettings.id, 1))
    .run();
  return json({ saved: true });
}
