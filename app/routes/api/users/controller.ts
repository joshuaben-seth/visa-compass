import { controller, type ControllerRoutes } from '@/routes/api/shared/index.ts';
import type { LoaderFunctionArgs } from 'react-router';
import {
  getUserDetails,
  getUserHistory,
  getUserPhoto,
  listUsers,
} from './functions/index.ts';
const routes: ControllerRoutes = {
  '/api/admin/users/:userId/photo': { GET: getUserPhoto },
  '/api/admin/users': { GET: listUsers },
  '/api/admin/users/:userId': { GET: getUserDetails },
  '/api/admin/users/:userId/:section': { GET: getUserHistory },
};
export function loader(args: LoaderFunctionArgs) {
  return controller(routes, args);
}
export const action = loader;
