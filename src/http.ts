import type { Env } from './env.ts';
export class HttpError extends Error {
  status: number;
  declare details?: Record<string,unknown>;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const json = (value: unknown, status = 200) => Response.json(value, { status });
export const rows = async <T = Record<string,any>>(db: D1Database, sql: string, ...params: unknown[]) => (await db.prepare(sql).bind(...params).all<T>()).results;
export const first = <T = Record<string,any>>(db: D1Database, sql: string, ...params: unknown[]) => db.prepare(sql).bind(...params).first<T>();
export const write = (db: D1Database, sql: string, ...params: unknown[]) => db.prepare(sql).bind(...params).run();

export function matchesETag(request: Request, etag: string) {
  const condition = request.headers.get('If-None-Match');
  if (!condition) return false;
  return condition.trim() === '*' || condition.split(',').some(value => {
    const tag = value.trim();
    return tag === etag || tag === 'W/' + etag;
  });
}

export async function readBytes(request: Pick<Request,'body'>, maximum: number) {
  if (!request.body) throw new HttpError(400, 'Request body is required.');
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maximum) throw new HttpError(413, 'This upload exceeds the size limit.');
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
    return value;
  } catch {
    throw new HttpError(400, 'The request contains invalid JSON.');
  }
}

export function text(value: unknown, limit: number, field: string, required = true) {
  if (typeof value !== 'string' || value.trim().length > limit || (required && !value.trim())) {
    throw new HttpError(400, field + ' must contain ' + (required ? '1 to ' : 'up to ') + limit + ' characters.');
  }
  return value.trim();
}

export async function rate(env: Env, key: string, maximum: number, windowMs: number) {
  if (!(await env.ACTION_LIMITS.getByName(key).allow(maximum, windowMs))) {
    throw new HttpError(429, 'Too many attempts. Please try again later.');
  }
}
