import {
  matchPath,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from 'react-router';
import { errorResponse, respond } from './http.ts';

type RequestArgs = LoaderFunctionArgs | ActionFunctionArgs;

type Handler = (args: RequestArgs) => unknown | Promise<unknown>;

export type ControllerRoutes = Record<string, Partial<Record<string, Handler>>>;

/** Match a declared API route, invoke its handler, and return an HTTP response. */
export async function controller(
  routes: ControllerRoutes,
  args: RequestArgs,
): Promise<Response> {
  try {
    const pathname = args.url.pathname;
    for (const [path, methods] of Object.entries(routes)) {
      const match = matchPath({ path, end: true }, pathname);
      if (!match) continue;
      const method = args.request.method === 'HEAD' ? 'GET' : args.request.method;
      const handler = methods[method];
      if (!handler) {
        const allowed = Object.keys(methods);
        if (allowed.includes('GET')) allowed.push('HEAD');
        return Response.json(
          { error: 'This method is unavailable.' },
          { status: 405, headers: { Allow: allowed.join(', ') } },
        );
      }
      const result = await handler({
        ...args,
        params: { ...args.params, ...match.params },
      });
      const response = respond(result);
      return args.request.method === 'HEAD' ? new Response(null, response) : response;
    }
    return Response.json({ error: 'This action was not found.' }, { status: 404 });
  } catch (error) {
    return errorResponse(error, args.request.method);
  }
}
