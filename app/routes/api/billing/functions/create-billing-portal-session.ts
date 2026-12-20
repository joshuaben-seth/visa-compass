import { hostedUrl, provider } from '@/routes/api/billing/helpers/client.ts';
import { billingCustomer } from '@/routes/api/billing/helpers/customers.ts';
import { HttpError, json } from '@/routes/api/shared/http.ts';
import { endpoint } from '@/routes/api/shared/request.ts';

export const createBillingPortalSession = endpoint(
  { member: true, policyExempt: true },
  async ({ env, user }) => {
    const customer = await billingCustomer(env, user);
    if (!customer) throw new HttpError(404, 'Billing action unavailable.');
    const portal = await provider(
      env,
      '/customers/' + encodeURIComponent(customer) + '/portal-sessions',
      { method: 'POST' },
    );
    return json({ url: hostedUrl(portal.portal_url || portal.url) });
  },
);
