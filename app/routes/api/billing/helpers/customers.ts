import { HttpError } from '@/routes/api/shared/http.ts';
import { database } from '@db/client.ts';
import { billingCustomers, billingOrders } from '@db/schema.ts';
import type { Member } from '@shared/types.ts';
import type { Env } from '@workers/env.ts';
import { and, desc, eq, isNotNull } from 'drizzle-orm';
import { billingMode } from './access.ts';
import { provider } from './client.ts';

export async function billingCustomer(env: Env, user: Member) {
  const db = database(env.DB);
  const mode = billingMode(env);
  const saved = await db
    .select({ id: billingCustomers.customerId })
    .from(billingCustomers)
    .where(and(eq(billingCustomers.mode, mode), eq(billingCustomers.userId, user.id)))
    .get();
  if (saved) return saved.id;
  const subscriber = await db
    .select({ id: billingOrders.customerId })
    .from(billingOrders)
    .where(
      and(
        eq(billingOrders.mode, mode),
        eq(billingOrders.userId, user.id),
        isNotNull(billingOrders.customerId),
      ),
    )
    .orderBy(desc(billingOrders.paidUntil), desc(billingOrders.created))
    .get();
  return subscriber?.id ?? null;
}

export async function createBillingCustomer(env: Env, user: Member) {
  if (!user.email) throw new HttpError(401, 'Sign in with a verified email.');
  const mode = billingMode(env);
  const created = await provider(env, '/customers', {
    key: 'vc-customer-' + user.id,
    data: { email: user.email, name: user.name },
  });
  const customerId = created.customer_id;
  if (!customerId) throw new HttpError(502, 'Bachs did not return a customer ID.');
  await database(env.DB)
    .insert(billingCustomers)
    .values({ mode, userId: user.id, customerId })
    .onConflictDoNothing({ target: [billingCustomers.mode, billingCustomers.userId] })
    .run();
  return (await billingCustomer(env, user)) ?? customerId;
}
