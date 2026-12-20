import { controller, type ControllerRoutes } from '@/routes/api/shared/index.ts';
import type { LoaderFunctionArgs } from 'react-router';
import {
  createBillingPortalSession,
  createSubscriptionCheckout,
  getBillingStatus,
  getReviewSales,
  getFilingPrices,
  getReviewPricing,
  updateFilingPrice,
  getPricingSettings,
  updateAccessSettings,
  updateReviewPricing,
  listBillingPrices,
  previewBillingPrice,
  publishBillingPrice,
  removeBillingPrice,
} from './functions/index.ts';
const routes: ControllerRoutes = {
  '/api/billing/checkout': { POST: createSubscriptionCheckout },
  '/api/billing/status': { GET: getBillingStatus },
  '/api/billing/portal': { POST: createBillingPortalSession },
  '/api/admin/billing/settings': { GET: getPricingSettings, PUT: updateAccessSettings },
  '/api/admin/billing/filing': { GET: getFilingPrices, PUT: updateFilingPrice },
  '/api/admin/billing/review-settings': {
    GET: getReviewPricing,
    PUT: updateReviewPricing,
  },
  '/api/admin/billing/review-sales': { GET: getReviewSales },
  '/api/admin/billing/prices': {
    GET: listBillingPrices,
    POST: publishBillingPrice,
    DELETE: removeBillingPrice,
  },
  '/api/admin/billing/preview': { GET: previewBillingPrice },
};
export function loader(args: LoaderFunctionArgs) {
  return controller(routes, args);
}
export const action = loader;
