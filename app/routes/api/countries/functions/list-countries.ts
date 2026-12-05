import { json } from '@/routes/api/shared/http.ts';
import countries from '@shared/countries.json';

export function listCountries() {
  return json(countries);
}
