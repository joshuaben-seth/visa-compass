import { HttpError } from '@shared/http-error.ts';
import { type Env } from '@workers/env.ts';

export { HttpError } from '@shared/http-error.ts';

declare const responseData: unique symbol;
export interface JsonResponse<Value> extends Response {
  readonly [responseData]: Value;
  json(): Promise<Value>;
}
export type ResponseValue<Value> =
  Value extends JsonResponse<infer Body>
    ? Body
    : Value extends Response
      ? never
      : Value;
export const json = <Value>(
  value: Value,
  status: number | ResponseInit = 200,
): JsonResponse<Value> =>
  Response.json(
    value,
    typeof status === 'number' ? { status } : status,
  ) as JsonResponse<Value>;

export function matchesETag(request: Request, etag: string) {
  const condition = request.headers.get('If-None-Match');
  if (!condition) return false;
  return (
    condition.trim() === '*' ||
    condition.split(',').some((value) => {
      const tag = value.trim();
      return tag === etag || tag === 'W/' + etag;
    })
  );
}

export async function readBytes(request: Pick<Request, 'body'>, maximum: number) {
  if (!request.body) throw new HttpError(400, 'Request body is required.');
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maximum)
        throw new HttpError(413, 'This upload exceeds the size limit.');
      chunks.push(value);
    }
  } finally {
    if (size > maximum) await reader.cancel();
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

export async function body(request: Request, maximum = 24_000) {
  if (!request.headers.get('Content-Type')?.startsWith('application/json')) {
    throw new HttpError(415, 'Send a JSON request.');
  }
  const bytes = await readBytes(request, maximum);
  try {
    const value = JSON.parse(new TextDecoder().decode(bytes));
    if (!value || Array.isArray(value) || typeof value !== 'object') throw new Error();
    return value as Record<string, unknown>;
  } catch {
    throw new HttpError(400, 'The request contains invalid JSON.');
  }
}

export function text(value: unknown, limit: number, field: string, required = true) {
  if (
    typeof value !== 'string' ||
    value.trim().length > limit ||
    (required && !value.trim())
  ) {
    throw new HttpError(
      400,
      field +
        ' must contain ' +
        (required ? '1 to ' : 'up to ') +
        limit +
        ' characters.',
    );
  }
  return value.trim();
}

export async function rate(env: Env, key: string, maximum: number, windowMs: number) {
  if (!(await env.ACTION_LIMITS.getByName(key).allow(maximum, windowMs))) {
    throw new HttpError(429, 'Too many attempts. Please try again later.');
  }
}

export function notModified(headers: HeadersInit): JsonResponse<never> {
  return new Response(null, { status: 304, headers }) as JsonResponse<never>;
}

export function respond<Value>(value: Value): JsonResponse<ResponseValue<Value>> {
  return (
    value instanceof Response
      ? value
      : value === undefined
        ? new Response(null, { status: 204 })
        : json(value)
  ) as JsonResponse<ResponseValue<Value>>;
}

export function errorResponse(error: unknown, method?: string): Response {
  let response: Response;
  if (error instanceof Response) response = error;
  else if (error instanceof HttpError)
    response = json({ error: error.message, ...error.details }, error.status);
  else {
    console.error('API request failed', {
      method,
      error: error instanceof Error ? error.name : 'UnknownError',
    });
    response = json(
      { error: 'VisaCompass could not complete this request. Please try again.' },
      500,
    );
  }
  return method === 'HEAD' ? new Response(null, response) : response;
}
