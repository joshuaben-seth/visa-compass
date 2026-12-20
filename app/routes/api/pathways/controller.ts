import { controller, type ControllerRoutes } from '@/routes/api/shared/index.ts';
import type { LoaderFunctionArgs } from 'react-router';
import {
  archivePathway,
  archivePathways,
  createPathway,
  getAdminPathway,
  listAdminPathways,
  listPathways,
  markPathwayReviewed,
  openPathwayDetails,
  requestPathwayValidation,
  retryPublication,
  publishPathways,
  restorePathway,
  restorePathways,
  updatePathway,
} from './functions/index.ts';
const routes: ControllerRoutes = {
  '/api/pathways': { GET: listPathways },
  '/api/pathways/:pathwayId/open': { POST: openPathwayDetails },
  '/api/pathways/:pathwayId/validation-requests': { POST: requestPathwayValidation },
  '/api/admin/pathways/publish': { POST: publishPathways },
  '/api/admin/pathways/archive': { POST: archivePathways },
  '/api/admin/pathways/restore': { POST: restorePathways },
  '/api/admin/pathways': { GET: listAdminPathways, POST: createPathway },
  '/api/admin/pathways/:pathwayId': { GET: getAdminPathway, PUT: updatePathway },
  '/api/admin/pathways/:pathwayId/retry-publication': { POST: retryPublication },
  '/api/admin/pathways/:pathwayId/archive': { POST: archivePathway },
  '/api/admin/pathways/:pathwayId/restore': { POST: restorePathway },
  '/api/admin/pathways/:pathwayId/human-review': { POST: markPathwayReviewed },
};
export function loader(args: LoaderFunctionArgs) {
  return controller(routes, args);
}
export const action = loader;
