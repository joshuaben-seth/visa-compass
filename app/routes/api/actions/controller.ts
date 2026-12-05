import { controller, type ControllerRoutes } from '@/routes/api/shared/index.ts';
import type { LoaderFunctionArgs } from 'react-router';
import {
  listActionAdministrators,
  listAdministratorActions,
} from './functions/index.ts';
const routes: ControllerRoutes = {
  '/api/admin/actions': { GET: listAdministratorActions },
  '/api/admin/actions/administrators': { GET: listActionAdministrators },
};
export function loader(args: LoaderFunctionArgs) {
  return controller(routes, args);
}
export const action = loader;
