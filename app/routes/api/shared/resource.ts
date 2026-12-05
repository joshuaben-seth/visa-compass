import { data, type LoaderFunctionArgs } from 'react-router';
import type { JsonResponse, ResponseValue } from './http.ts';

type Resource = (args: LoaderFunctionArgs) => Response | Promise<Response>;
type ResourceValue<Handler extends Resource> = ResponseValue<
  Awaited<ReturnType<Handler>>
>;

function errorMessage(body: unknown): string {
  return body && typeof body === 'object' && 'error' in body
    ? String(body.error)
    : 'This page could not load.';
}

/** Reuse an endpoint with the original request identity and framework context. */
export async function resource<Handler extends Resource>(
  args: LoaderFunctionArgs,
  path: string,
  handler: Handler,
  params = args.params,
): Promise<ResourceValue<Handler>> {
  const response = await handler({
    ...args,
    params,
    url: new URL(path, args.request.url),
    request: new Request(new URL(path, args.request.url), {
      headers: args.request.headers,
      cf: args.request.cf,
    }),
  });
  const body: unknown = await response.json();
  if (!response.ok) throw data(errorMessage(body), { status: response.status });
  return body as ResourceValue<Handler>;
}

export async function apiRequest<Handler extends Resource>(
  args: LoaderFunctionArgs,
  path: string,
  handler: Handler,
  method = 'GET',
  payload?: unknown,
): Promise<JsonResponse<ResourceValue<Handler>>> {
  const url = new URL(path, args.request.url);
  const headers = new Headers(args.request.headers);
  if (
    method !== 'GET' &&
    !['GET', 'HEAD'].includes(args.request.method) &&
    args.request.headers.get('Origin') !== url.origin
  )
    throw data('Open this action from VisaCompass.', { status: 403 });
  if (method !== 'GET') {
    headers.set('Origin', url.origin);
    headers.set('Content-Type', 'application/json');
  }
  return (await handler({
    ...args,
    url,
    request: new Request(url, {
      method,
      headers,
      cf: args.request.cf,
      body: payload === undefined ? undefined : JSON.stringify(payload),
    }),
  })) as JsonResponse<ResourceValue<Handler>>;
}

export async function memberResource<Handler extends Resource>(
  args: LoaderFunctionArgs,
  path: string,
  handler: Handler,
): Promise<ResourceValue<Handler> | null> {
  const response = await apiRequest(args, path, handler);
  const body = await response.json();
  if (response.status === 401) return null;
  if (!response.ok) throw data(errorMessage(body), { status: response.status });
  return body;
}

export function requireActionOrigin(request: Request): void {
  if (request.headers.get('Origin') !== new URL(request.url).origin)
    throw data('Open this action from VisaCompass.', { status: 403 });
}
