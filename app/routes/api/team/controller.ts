import { controller, type ControllerRoutes } from '@/routes/api/shared/index.ts';
import type { LoaderFunctionArgs } from 'react-router';
import {
  addAdministrator,
  createAdministratorInvitation,
  listAdministratorInvitations,
  listAdministrators,
  removeAdministrator,
  revokeAdministratorInvitation,
  updateAdministrator,
  updateAdministratorInvitation,
} from './functions/index.ts';
const routes: ControllerRoutes = {
  '/api/admin/team': { GET: listAdministrators, POST: addAdministrator },
  '/api/admin/team/:id': { PUT: updateAdministrator, DELETE: removeAdministrator },
  '/api/admin/invites': {
    GET: listAdministratorInvitations,
    POST: createAdministratorInvitation,
  },
  '/api/admin/invites/:id': {
    PUT: updateAdministratorInvitation,
    DELETE: revokeAdministratorInvitation,
  },
};
export function loader(args: LoaderFunctionArgs) {
  return controller(routes, args);
}
export const action = loader;
