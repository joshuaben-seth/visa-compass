import { controller, type ControllerRoutes } from '@/routes/api/shared/index.ts';
import type { LoaderFunctionArgs } from 'react-router';
import { listPathwayUpdates, markPathwayUpdateSeen } from './functions/index.ts';
const routes: ControllerRoutes = {
  '/api/updates': { GET: listPathwayUpdates },
  '/api/updates/:updateId/seen': { POST: markPathwayUpdateSeen },
};
export function loader(args: LoaderFunctionArgs) {
  return controller(routes, args);
}
export const action = loader;
