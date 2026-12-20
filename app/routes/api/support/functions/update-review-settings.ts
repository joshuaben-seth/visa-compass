import { saveReviewSettings } from '@/routes/api/billing/helpers/review-settings.ts';
import { endpoint } from '@/routes/api/shared/index.ts';

export const updateReviewSettings = endpoint({ admin: 'support' }, ({ request, env }) =>
  saveReviewSettings(request, env),
);
