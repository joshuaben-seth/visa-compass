import { billingCustomer } from '../helpers/customers.ts';
import { allowances } from '../helpers/allowances.ts';
import { billingMode, subscribed } from '@/routes/api/billing/helpers/access.ts';
import { quote } from '@/routes/api/billing/helpers/subscriptions.ts';
import { json } from '@/routes/api/shared/http.ts';
import { endpoint } from '@/routes/api/shared/request.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import { and, eq } from 'drizzle-orm';

export const getBillingStatus = endpoint(
  { member: true },
  async ({ env, user, url, country }) => {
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
      limits: await allowances(env),
      paid: await subscribed(env, user),
      price: await quote(env, country),
      canManage: Boolean(await billingCustomer(env, user)),
      order: pending,
    });
  },
);
