import { controller, type ControllerRoutes } from '@/routes/api/shared/index.ts';
import type { LoaderFunctionArgs } from 'react-router';
import { getProviderSettings, updateProviderSettings } from './functions/index.ts';
const routes: ControllerRoutes = {
  '/api/admin/providers': { GET: getProviderSettings, POST: updateProviderSettings },
};
export function loader(args: LoaderFunctionArgs) {
  return controller(routes, args);
}
export const action = loader;
