import { endpoint } from '@/routes/api/shared/index.ts';
import { filingPrices } from '@/routes/api/providers/helpers/filing-pricing.ts';

export const getFilingPrices = endpoint({ admin: 'filing-pricing' }, ({ env }) =>
  filingPrices(env),
);
