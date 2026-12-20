import { endpoint } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import { reviewSettings } from '@db/schema.ts';
import { eq } from 'drizzle-orm';

export const getReviewPricing = endpoint(
  { admin: 'review-pricing' },
  async ({ env }) => {
    const settings = await database(env.DB)
      .select()
      .from(reviewSettings)
      .where(eq(reviewSettings.id, 1))
      .get();
    return { settings };
  },
);
