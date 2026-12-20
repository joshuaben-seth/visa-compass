import { endpoint } from '@/routes/api/shared/index.ts';
import { saveReviewSettings } from '../helpers/review-settings.ts';

export const updateReviewPricing = endpoint(
  { admin: 'review-pricing' },
  ({ request, env }) => saveReviewSettings(request, env),
);
