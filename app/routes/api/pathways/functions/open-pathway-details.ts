import { openPathway } from '@/routes/api/billing/helpers/access.ts';
import { json } from '@/routes/api/shared/http.ts';
import { endpoint, identifier } from '@/routes/api/shared/request.ts';

export const openPathwayDetails = endpoint(
  { policyExempt: true },
  async ({ env, params, user, guest }) => {
    const response = json(
      await openPathway(env, user, identifier(params.pathwayId, 'pathway'), guest),
    );
    if (!user && guest.cookie) response.headers.set('Set-Cookie', guest.cookie);
    return response;
  },
);
