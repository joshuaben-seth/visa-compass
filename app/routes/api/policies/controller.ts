import { controller, type ControllerRoutes } from '@/routes/api/shared/index.ts';
import type { LoaderFunctionArgs } from 'react-router';
import { acceptCurrentPolicies } from './functions/index.ts';
const routes: ControllerRoutes = {
  '/api/policies/accept': { POST: acceptCurrentPolicies },
};
export function loader(args: LoaderFunctionArgs) {
  return controller(routes, args);
}
export const action = loader;
