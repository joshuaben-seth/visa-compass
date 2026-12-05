import { endpoint, HttpError } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import { validationRequests } from '@db/schema.ts';
import { and, eq, ne } from 'drizzle-orm';
export const markReviewSeen = endpoint(
  { member: true },
  async ({ env, user, params }) => {
    const result = await database(env.DB)
      .update(validationRequests)
      .set({ seen: 1 })
      .where(
        and(
          eq(validationRequests.id, params.reviewId ?? ''),
          eq(validationRequests.userId, user.id),
          ne(validationRequests.state, 'open'),
        ),
      )
      .run();
    if (!result.meta.changes) throw new HttpError(404, 'Review outcome unavailable.');
    return { success: true };
  },
);
