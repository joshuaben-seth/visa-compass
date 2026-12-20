import { preparationLimit } from '@/routes/api/billing/helpers/allowances.ts';
import { subscribed } from '@/routes/api/billing/helpers/access.ts';
import { HttpError, json } from '@/routes/api/shared/http.ts';
import { endpoint, identifier } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import { and, count, eq, exists, gt, isNull, sql } from 'drizzle-orm';
export const chooseEditableApplication = endpoint(
  { member: true },
  async ({ env, params, user }) => {
    const id = identifier(params.planId);

    if (await subscribed(env, user))
      throw new HttpError(409, 'All your applications are editable.');
    const result = await database(env.DB)
      .update(schema.users)
      .set({ freeApplication: id })
      .where(
        and(
          eq(schema.users.id, user.id),
          isNull(schema.users.freeApplication),
          gt(preparationLimit(database(env.DB)), 0),
          gt(
            sql<number>`${database(env.DB).select({ count: count() }).from(schema.plans).where(eq(schema.plans.userId, schema.users.id))}`,
            1,
          ),
          exists(
            database(env.DB)
              .select({ id: schema.plans.id })
              .from(schema.plans)
              .where(and(eq(schema.plans.id, id), eq(schema.plans.userId, user.id))),
          ),
        ),
      )
      .returning({ id: schema.users.id })
      .get();
    if (!result)
      throw new HttpError(
        409,
        'An editable application has already been chosen or the application is unavailable.',
      );
    return json({ success: true });
  },
);
