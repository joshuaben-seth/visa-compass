import { generateDirectoryOverviews } from '@/routes/api/pathways/helpers/directory-overviews.ts';
import { advancePublicationQueue } from '@/routes/api/pathways/helpers/publication-queue.ts';
import { cloudflareContext, nonceContext, visitorContext } from '@/lib/context.ts';
import { deliverMilestones } from '@/routes/api/analytics/helpers/index.ts';
import { guestIdentity } from '@/routes/api/billing/helpers/access.ts';
import { processEvents } from '@/routes/api/billing/helpers/subscriptions.ts';
import { cleanup } from '@/routes/api/documents/helpers/storage.ts';
import { migratePathwayImages } from '@/routes/api/pathways/helpers/images.ts';
import { sendRefunds } from '@/routes/api/plans/helpers/orders.ts';
import { serviceWork } from '@/routes/api/plans/helpers/work.ts';
import { maintainPhotos } from '@/routes/api/profile/helpers/profile-photos.ts';
import { beginImports } from '@/routes/api/providers/helpers/catalogue.ts';
import deployment from '@config';
import { createRequestHandler, RouterContextProvider } from 'react-router';
import { type Env } from './env.ts';
import { securityHeaders } from './security-headers.ts';

export { ResearchJob } from '@/routes/api/research/helpers/research-job.ts';

export {
  ActionLimits,
  RetiredValidation as WeeklyValidation,
} from './action-limits.ts';

const handle = createRequestHandler(
  () => import('virtual:react-router/server-build'),
  import.meta.env.MODE,
);

export default {
  async fetch(request, env, ctx) {
    const nonce = crypto.randomUUID();
    let response: Response;
    try {
      const context = new RouterContextProvider();
      context.set(cloudflareContext, {
        env,
        ctx,
        country:
          typeof request.cf?.country === 'string' ? request.cf.country : undefined,
      });
      context.set(nonceContext, nonce);
      context.set(visitorContext, guestIdentity(request));
      response = await handle(request, context);
    } catch (error) {
      console.error('Request failed', { method: request.method, error: error.name });
      response = Response.json(
        { error: 'VisaCompass could not complete this request. Please try again.' },
        { status: 500 },
      );
    }
    response = new Response(response.body, response);
    for (const [name, value] of Object.entries(securityHeaders))
      response.headers.set(
        name,
        name === 'Content-Security-Policy'
          ? value.replace(
              "script-src 'self'",
              "script-src 'self' 'nonce-" + nonce + "'",
            )
          : value,
      );
    if (!response.headers.has('Cache-Control'))
      response.headers.set('Cache-Control', 'private, no-store');
    return response;
  },
  scheduled(event, env, ctx) {
    if (event.cron === deployment.billingCron) {
      ctx.waitUntil(processEvents(env).then(() => serviceWork(env)));
      ctx.waitUntil(sendRefunds(env));
      ctx.waitUntil(beginImports(env, undefined, true));
      ctx.waitUntil(advancePublicationQueue(env));
      ctx.waitUntil(generateDirectoryOverviews(env));
      ctx.waitUntil(deliverMilestones(env));
    } else if (event.cron === deployment.cleanupCron) {
      ctx.waitUntil(cleanup(env));
      ctx.waitUntil(maintainPhotos(env));
      ctx.waitUntil(migratePathwayImages(env));
    }
  },
} satisfies ExportedHandler<Env>;
