import { hostedUrl, provider } from '@/routes/api/billing/helpers/client.ts';
import { latestSubscription } from '@/routes/api/billing/helpers/subscriptions.ts';
import { HttpError, json } from '@/routes/api/shared/http.ts';
import { endpoint } from '@/routes/api/shared/request.ts';

export const createBillingPortalSession = endpoint(
  { member: true, policyExempt: true },
  async ({ env, user }) => {
    const order = await latestSubscription(env, user);
    if (!order?.customer_id) throw new HttpError(404, 'Billing action unavailable.');
    const portal = await provider(
      env,
      '/customers/' + encodeURIComponent(order.customer_id) + '/portal-sessions',
      { method: 'POST' },
    );
    return json({ url: hostedUrl(portal.portal_url || portal.url) });
  },
);
