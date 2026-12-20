import { BachsRequestError, provider } from '@/routes/api/billing/helpers/client.ts';
import { HttpError } from '@/routes/api/shared/http.ts';
import { database } from '@db/client.ts';
import { serviceOrders } from '@db/schema.ts';
import type { ServiceQuote } from '@shared/domain.ts';
import type { BachsResponse } from '@shared/provider-types.ts';
import type { Env } from '@workers/env.ts';
import { and, eq } from 'drizzle-orm';

export const savedCardReference = 'vc-card-';

export async function releaseCardPayment(env: Env, id: string) {
  await database(env.DB)
    .update(serviceOrders)
    .set({
      paymentRoute: 'hosted',
      state: 'quoted',
      reason: 'The saved card could not be charged. Choose another payment method.',
    })
    .where(
      and(
        eq(serviceOrders.id, id),
        eq(serviceOrders.state, 'checkout'),
        eq(serviceOrders.paymentRoute, 'card'),
      ),
    )
    .run();
}

const cardRefusals = new Set([
  'NO_SAVED_PAYMENT_METHOD',
  'SAVED_PAYMENT_METHOD_NOT_FOUND',
  'PAYMENT_METHOD_UNUSABLE',
  'PAYMENT_METHOD_NOT_ENABLED',
]);

export async function chargeSavedCard(
  env: Env,
  id: string,
  customer: string,
  quote: ServiceQuote,
  { retry = false, expired = false } = {},
) {
  const reference = savedCardReference + id;
  try {
    let result: BachsResponse | undefined;
    if (retry) {
      const payments = await provider<{ items: BachsResponse[] }>(
        env,
        '/payments?search=' + encodeURIComponent(reference),
      );
      result = payments.items.find((payment) => payment.reference === reference);
    }
    if (!result && !expired)
      result = await provider(env, '/charges', {
        key: reference,
        data: {
          customer,
          amount: quote.total,
          currency: quote.currency,
          description: 'VisaCompass application service',
          reference,
        },
      });
    // A missing result is inconclusive, including after the local quote expires.
    if (result?.status?.toLowerCase() !== 'failed') return;
  } catch (error) {
    if (
      !(error instanceof BachsRequestError) ||
      !error.code ||
      !cardRefusals.has(error.code)
    )
      throw new HttpError(
        502,
        'Bachs is still checking this payment. Use the saved-card button to check again.',
      );
  }
  await releaseCardPayment(env, id);
}
