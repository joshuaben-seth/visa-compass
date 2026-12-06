import { cloudflareContext, visitorContext } from '@/lib/context.ts';
import { auditAdminAction } from '@/routes/api/actions/helpers/audit.ts';
import { getUser } from '@/routes/api/auth/helpers/authentication.ts';
import { guestIdentity } from '@/routes/api/billing/helpers/access.ts';
import { policyState } from '@/routes/api/policies/helpers/policy-state.ts';
import { HttpError } from '@/routes/api/shared/http.ts';
import { canOpenPage } from '@shared/staff-pages.ts';
import { type Member } from '@shared/types.ts';
import { type Env } from '@workers/env.ts';
import { type ActionFunctionArgs, type LoaderFunctionArgs } from 'react-router';
import type { JsonResponse, ResponseValue } from './http.ts';
import { errorResponse, respond } from './http.ts';

export interface ApiContext {
  request: Request;
  env: Env;
  ctx: ExecutionContext;
  url: URL;
  params: Record<string, string | undefined>;
  user: Member | null;
  guest: ReturnType<typeof guestIdentity>;
  subject: string;
  country?: string;
}

export interface Options {
  public?: boolean;
  member?: boolean;
  admin?: string;
  policyExempt?: boolean;
  csrfExempt?: boolean;
  reviewVersion?: boolean;
}

/** Shared request policy. Route files choose methods and handlers, never URL parsing. */
type EndpointContext<Config extends Options> = Omit<ApiContext, 'user'> & {
  user: Config extends { member: true } | { admin: string } ? Member : Member | null;
};

export function endpoint<Config extends Options, Result>(
  options: Config,
  handler: (context: EndpointContext<Config>) => Result | Promise<Result>,
) {
  return async ({
    request,
    context,
    params,
    url,
  }: LoaderFunctionArgs | ActionFunctionArgs): Promise<
    JsonResponse<ResponseValue<Result>>
  > => {
    try {
      const { env, ctx, country } = context.get(cloudflareContext);
      const mutation = !['GET', 'HEAD'].includes(request.method);
      if (
        mutation &&
        !options.csrfExempt &&
        request.headers.get('Origin') !== url.origin
      )
        throw new HttpError(403, 'Open this action from VisaCompass.');
      const user = options.public
        ? null
        : await getUser(request, env, url, options.reviewVersion);
      const guest = context.get(visitorContext);
      const subject = user ? 'user:' + user.id : 'visitor:' + guest.id;
      const run = async () => {
        if (options.admin && !canOpenPage(user, options.admin))
          throw new HttpError(
            user ? 403 : 401,
            'You do not have access to this backoffice page.',
          );
        if (options.member && !user)
          throw new HttpError(401, 'Sign in to access your workspace.');
        if (
          user &&
          mutation &&
          !options.policyExempt &&
          (await policyState(env, subject)).pending.length
        )
          throw new HttpError(
            428,
            'Accept the notices at the bottom of the page before making this change.',
          );
        const result = await handler({
          request,
          env,
          ctx,
          url,
          params,
          user,
          guest,
          subject,
          country:
            country ??
            (typeof request.cf?.country === 'string' ? request.cf.country : undefined),
        } as EndpointContext<Config>);
        return respond(result);
      };
      return (
        options.admin
          ? await auditAdminAction(env, user, options.admin, request, url, run)
          : await run()
      ) as JsonResponse<ResponseValue<Result>>;
    } catch (error) {
      return errorResponse(error, request.method) as JsonResponse<
        ResponseValue<Result>
      >;
    }
  };
}

export function method(request: Request, allowed: string[]) {
  if (
    !allowed.includes(request.method) &&
    !(request.method === 'HEAD' && allowed.includes('GET'))
  )
    throw new HttpError(405, 'This method is unavailable.');
}

export function identifier(
  value: string | undefined,
  kind: 'pathway' | 'uuid' | 'country' = 'uuid',
) {
  const pattern =
    kind === 'pathway'
      ? /^[a-z0-9-]{3,70}$/
      : kind === 'country'
        ? /^[A-Z]{2}$/
        : /^[0-9a-f-]{36}$/;
  if (!value || !pattern.test(value))
    throw new HttpError(404, 'This action was not found.');
  return value;
}
