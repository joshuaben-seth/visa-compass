import { controller, type ControllerRoutes } from '@/routes/api/shared/index.ts';
import type { LoaderFunctionArgs } from 'react-router';
import {
  attachChecklistDocument,
  chooseEditableApplication,
  createApplication,
  createProcessingEnquiry,
  deleteApplication,
  getApplication,
  getApplicationSupport,
  listApplications,
  listApplicationServices,
  manageApplicationService,
  refreshApplication,
  updateApplicationNote,
  updateChecklistItem,
  updateChecklistNote,
} from './functions/index.ts';
const routes: ControllerRoutes = {
  '/api/plans': { GET: listApplications, POST: createApplication },
  '/api/plans/:planId': { GET: getApplication, DELETE: deleteApplication },
  '/api/plans/:planId/refresh': { POST: refreshApplication },
  '/api/plans/:planId/choose': { POST: chooseEditableApplication },
  '/api/plans/:planId/notes': { PUT: updateApplicationNote },
  '/api/plans/:planId/notes/:itemId': { PUT: updateChecklistNote },
  '/api/plans/:planId/checks/:itemId': { PUT: updateChecklistItem },
  '/api/plans/:planId/documents/:itemId': { POST: attachChecklistDocument },
  '/api/plans/:planId/services': {
    GET: listApplicationServices,
    POST: manageApplicationService,
  },
  '/api/plans/:planId/support': {
    GET: getApplicationSupport,
    POST: createProcessingEnquiry,
  },
};
export function loader(args: LoaderFunctionArgs) {
  return controller(routes, args);
}
export const action = loader;
