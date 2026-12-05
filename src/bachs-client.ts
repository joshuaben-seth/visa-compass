import type { Env } from './env.ts';
import { billingMode } from './access.ts';
import { HttpError } from './http.ts';

export async function provider(
  env: Env,
  path: string,
  { data, key, method }: { data?: unknown; key?: string; method?: string } = {},
) {
  const mode = billingMode(env);
  if (!env.BACHS_API_KEY?.startsWith('sk_' + mode + '_'))
    throw new HttpError(503, 'Billing is awaiting configuration.');
  const base = mode === 'live' ? 'https://api.bachs.io' : 'https://sandbox-api.bachs.io';
  const response = await fetch(base + '/v1' + path, {
    method: method || (data ? 'POST' : 'GET'),
    headers: {
      Authorization: 'Bearer ' + env.BACHS_API_KEY,
      'Content-Type': 'application/json',
      ...(key && { 'Idempotency-Key': key }),
    },
    body: data ? JSON.stringify(data) : undefined,
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new HttpError(502, 'Bachs could not complete the billing request.');
  const payload = await response.json<Record<string, any>>();
  return payload.data ?? payload;
}

export function hostedUrl(value) {
  if (typeof value !== 'string' || !value.startsWith('https://'))
    throw new HttpError(502, 'Bachs did not return a checkout or portal link.');
  return value;
}
