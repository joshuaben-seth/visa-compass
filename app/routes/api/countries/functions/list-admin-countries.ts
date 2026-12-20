import { endpoint } from '@/routes/api/shared/request.ts';
import countries from '@shared/countries.json';
import { enabledCodes } from '../helpers/enabled-codes.ts';

export const listAdminCountries = endpoint({ admin: 'pathways' }, async ({ env }) => {
  const enabled = await enabledCodes(env.DB);
  return countries.map((country) => ({
    ...country,
    enabled: enabled.has(country.code),
  }));
});
