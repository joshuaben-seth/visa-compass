import { controller, type ControllerRoutes } from '@/routes/api/shared/index.ts';
import type { LoaderFunctionArgs } from 'react-router';
import {
  discoverPathways,
  getResearchJob,
  listResearchModels,
  researchPathwayDetails,
  setResearchModel,
  startResearchJob,
  stopResearchJob,
} from './functions/index.ts';
const routes: ControllerRoutes = {
  '/api/admin/research/job': {
    GET: getResearchJob,
    POST: startResearchJob,
    PATCH: stopResearchJob,
  },
  '/api/admin/research/models': { GET: listResearchModels },
  '/api/admin/research/preference': { PUT: setResearchModel },
  '/api/admin/research/discover': { POST: discoverPathways },
  '/api/admin/research/detail': { POST: researchPathwayDetails },
};
export function loader(args: LoaderFunctionArgs) {
  return controller(routes, args);
}
export const action = loader;
