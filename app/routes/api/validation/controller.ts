import { controller, type ControllerRoutes } from '@/routes/api/shared/index.ts';
import type { LoaderFunctionArgs } from 'react-router';
import { listValidationRequests, updateValidationRequest } from './functions/index.ts';
const routes: ControllerRoutes = {
  '/api/admin/validation': { GET: listValidationRequests },
  '/api/admin/validation/:id': { PUT: updateValidationRequest },
};
export function loader(args: LoaderFunctionArgs) {
  return controller(routes, args);
}
export const action = loader;
