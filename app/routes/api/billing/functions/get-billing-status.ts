import { billingMode, subscribed } from '@/routes/api/billing/helpers/access.ts';
import {
  latestSubscription,
  quote,
} from '@/routes/api/billing/helpers/subscriptions.ts';
import { json } from '@/routes/api/shared/http.ts';
import { endpoint } from '@/routes/api/shared/request.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import { and, eq } from 'drizzle-orm';

export const getBillingStatus = endpoint(
  { member: true },
  async ({ request, env, user, url }) => {
    const order = await latestSubscription(env, user);
    const pending = await database(env.DB)
      .select({
        intent: schema.billingOrders.intent,
        state: schema.billingOrders.state,
        paid_until: schema.billingOrders.paidUntil,
      })
      .from(schema.billingOrders)
      .where(
        and(
          eq(schema.billingOrders.id, url.searchParams.get('order') ?? ''),
          eq(schema.billingOrders.mode, billingMode(env)),
          eq(schema.billingOrders.userId, user.id),
        ),
      )
      .get();
    return json({
      paid: await subscribed(env, user),
      price: await quote(env, request.cf?.country),
      canManage: Boolean(order?.customer_id),
      order: pending,
    });
  },
);
