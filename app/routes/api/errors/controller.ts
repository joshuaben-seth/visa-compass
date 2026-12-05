import { controller, type ControllerRoutes } from '@/routes/api/shared/index.ts';
import type { LoaderFunctionArgs } from 'react-router';
import { routeNotFound } from './functions/index.ts';
const routes: ControllerRoutes = {
  '/api/*': {
    GET: routeNotFound,
    POST: routeNotFound,
    PUT: routeNotFound,
    PATCH: routeNotFound,
    DELETE: routeNotFound,
  },
};
export function loader(args: LoaderFunctionArgs) {
  return controller(routes, args);
}
export const action = loader;
