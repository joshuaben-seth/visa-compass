import { controller, type ControllerRoutes } from '@/routes/api/shared/index.ts';
import type { LoaderFunctionArgs } from 'react-router';
import {
  createBillingPortalSession,
  createSubscriptionCheckout,
  getBillingStatus,
  listBillingPrices,
  previewBillingPrice,
  publishBillingPrice,
} from './functions/index.ts';
const routes: ControllerRoutes = {
  '/api/billing/checkout': { POST: createSubscriptionCheckout },
  '/api/billing/status': { GET: getBillingStatus },
  '/api/billing/portal': { POST: createBillingPortalSession },
  '/api/admin/billing/prices': { GET: listBillingPrices, POST: publishBillingPrice },
  '/api/admin/billing/preview': { GET: previewBillingPrice },
};
export function loader(args: LoaderFunctionArgs) {
  return controller(routes, args);
}
export const action = loader;
