import { endpoint } from '@/routes/api/shared/index.ts';
import { allowances } from '../helpers/allowances.ts';

export const getPricingSettings = endpoint({ admin: 'billing' }, async ({ env }) => {
  return { access: await allowances(env) };
});
