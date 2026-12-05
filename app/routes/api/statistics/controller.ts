import { controller, type ControllerRoutes } from '@/routes/api/shared/index.ts';
import type { LoaderFunctionArgs } from 'react-router';
import { getStatistics } from './functions/index.ts';
const routes: ControllerRoutes = {
  '/api/admin/statistics': { GET: getStatistics },
};
export function loader(args: LoaderFunctionArgs) {
  return controller(routes, args);
}
export const action = loader;
