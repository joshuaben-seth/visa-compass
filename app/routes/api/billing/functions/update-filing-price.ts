import { HttpError } from '@/routes/api/shared/http.ts';
import { endpoint, payload } from '@/routes/api/shared/index.ts';
import { saveFilingPrice } from '@/routes/api/providers/helpers/filing-pricing.ts';
import { providerSettingsPayload } from '@/routes/api/providers/helpers/payloads.ts';

export const updateFilingPrice = endpoint(
  { admin: 'filing-pricing' },
  async ({ env, request }) => {
    const input = await payload(request, providerSettingsPayload);
    if (
      (input.action !== 'default' && input.action !== 'offer') ||
      input.service !== 'filing'
    )
      throw new HttpError(400, 'Choose a filing price or offer.');
    await saveFilingPrice(env.DB, input);
    return { saved: true };
  },
);
