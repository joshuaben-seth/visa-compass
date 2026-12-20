import { billingMode } from '@/routes/api/billing/helpers/access.ts';
import { HttpError } from '@/routes/api/shared/http.ts';
import type { BachsResponse } from '@shared/provider-types.ts';
import { type Env } from '@workers/env.ts';

export class BachsRequestError extends HttpError {
  constructor(readonly code: string | undefined) {
    super(502, 'Bachs could not complete the billing request.');
  }
}

export async function provider<Result = BachsResponse>(
  env: Env,
  path: string,
  { data, key, method }: { data?: unknown; key?: string; method?: string } = {},
) {
  const mode = billingMode(env);
  if (!env.BACHS_API_KEY?.startsWith('sk_' + mode + '_'))
    throw new HttpError(503, 'Billing is awaiting configuration.');
  const base =
    mode === 'live' ? 'https://api.bachs.io' : 'https://sandbox-api.bachs.io';
  const response = await fetch(base + '/v1' + path, {
    method: method || (data ? 'POST' : 'GET'),
    redirect: 'manual',
    headers: {
      Authorization: 'Bearer ' + env.BACHS_API_KEY,
      'Content-Type': 'application/json',
      ...(key && { 'Idempotency-Key': key }),
    },
    body: data ? JSON.stringify(data) : undefined,
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) {
    const details = await response
      .json<{ error_code?: string }>()
      .catch(() => undefined);
    throw new BachsRequestError(
      response.status < 500 ? details?.error_code : undefined,
    );
  }
  const payload = await response.json<Result & { data?: Result }>();
  return payload.data ?? payload;
}

export function hostedUrl(value: unknown) {
  if (typeof value !== 'string' || !value.startsWith('https://'))
    throw new HttpError(502, 'Bachs did not return a checkout or portal link.');
  return value;
}
