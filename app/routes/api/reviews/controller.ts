import { controller, type ControllerRoutes } from '@/routes/api/shared/index.ts';
import type { LoaderFunctionArgs } from 'react-router';
import { listMyReviews, markReviewSeen } from './functions/index.ts';
const routes: ControllerRoutes = {
  '/api/my-reviews': { GET: listMyReviews },
  '/api/my-reviews/:reviewId/seen': { POST: markReviewSeen },
};
export function loader(args: LoaderFunctionArgs) {
  return controller(routes, args);
}
export const action = loader;
