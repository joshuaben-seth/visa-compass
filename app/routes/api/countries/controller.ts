import { controller, type ControllerRoutes } from '@/routes/api/shared/index.ts';
import type { LoaderFunctionArgs } from 'react-router';
import {
  listAdminCountries,
  listCountries,
  updateEnabledCountries,
} from './functions/index.ts';
const routes: ControllerRoutes = {
  '/api/countries': { GET: listCountries },
  '/api/admin/countries': { GET: listAdminCountries, PUT: updateEnabledCountries },
};
export function loader(args: LoaderFunctionArgs) {
  return controller(routes, args);
}
export const action = loader;
