import { quote } from '@/routes/api/billing/helpers/subscriptions.ts';
import { json } from '@/routes/api/shared/http.ts';
import { endpoint } from '@/routes/api/shared/request.ts';

export const previewBillingPrice = endpoint(
  { admin: 'billing' },
  async ({ env, url }) => {
    return json({
      price: await quote(env, url.searchParams.get('country')?.toUpperCase()),
    });
  },
);
