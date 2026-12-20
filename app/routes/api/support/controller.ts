import { controller, type ControllerRoutes } from '@/routes/api/shared/index.ts';
import type { LoaderFunctionArgs } from 'react-router';
import {
  completeDocumentReview,
  startReviewJob,
  refreshReviewJob,
  getReviewDocument,
  getSupportDesk,
  replyToEnquiry,
  updateReviewSettings,
} from './functions/index.ts';
const routes: ControllerRoutes = {
  '/api/admin/support': { GET: getSupportDesk },
  '/api/admin/support/settings': { PUT: updateReviewSettings },
  '/api/admin/support/enquiries/:planId': { PUT: replyToEnquiry },
  '/api/admin/support/reviews/:reviewId': { PUT: completeDocumentReview },
  '/api/admin/support/reviews/:reviewId/jobs': { POST: startReviewJob },
  '/api/admin/support/jobs/:jobId': { PUT: refreshReviewJob },
  '/api/admin/support/reviews/:reviewId/:documentId': { GET: getReviewDocument },
};
export function loader(args: LoaderFunctionArgs) {
  return controller(routes, args);
}
export const action = loader;
