import { endpoint } from '@/routes/api/shared/request.ts';
import countries from '@shared/countries.json';
export const listAdminCountries = endpoint(
  { admin: 'pathways' },
  async () => countries,
);
