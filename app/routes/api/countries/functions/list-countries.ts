import { endpoint } from '@/routes/api/shared/request.ts';
import countries from '@shared/countries.json';
import { enabledCodes } from '../helpers/enabled-codes.ts';

export const listCountries = endpoint({ public: true }, async ({ env }) => {
  const enabled = await enabledCodes(env.DB);
  return countries.filter((country) => enabled.has(country.code));
});
