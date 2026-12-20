import { billingCustomer } from '../helpers/customers.ts';
import { billingMode } from '@/routes/api/billing/helpers/access.ts';
import { hostedUrl, provider } from '@/routes/api/billing/helpers/client.ts';
import { quote, supported } from '@/routes/api/billing/helpers/subscriptions.ts';
import { HttpError, json } from '@/routes/api/shared/http.ts';
import { payload } from '@/routes/api/shared/index.ts';
import { endpoint } from '@/routes/api/shared/request.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import { type Member } from '@shared/types.ts';
import { type Env } from '@workers/env.ts';
import { and, eq, sql } from 'drizzle-orm';
import { redirectDocument } from 'react-router';
import { z } from 'zod';

const requestSchema = z.object({
  priceId: z.string(),
  intent: z.string().optional(),
  redirectToCheckout: z.boolean().optional(),
});

async function checkout(
  request: Request,
  env: Env,
  user: Member,
  url: URL,
  country?: string,
) {
  if (!user?.email) throw new HttpError(401, 'Sign in with a verified email.');
  const data = await payload(request, requestSchema);
  const checkoutResponse = (href: string) =>
    data.redirectToCheckout ? redirectDocument(href, 303) : json({ url: href });
  const price = await quote(env, country);
  if (!price || price.id !== data.priceId)
    throw new HttpError(409, 'The price has changed. Refresh the offer.');
  if (!supported(env).has(price.currency))
    throw new HttpError(
      503,
      'Subscription payments in ' +
        price.currency +
        ' are awaiting activation. Please contact us for help.',
    );
  if (!env.BACHS_WEBHOOK_SECRET)
    throw new HttpError(503, 'Checkout is awaiting webhook configuration.');
  const mode = billingMode(env);
  const existing = await database(env.DB)
    .select({ id: schema.billingOrders.id })
    .from(schema.billingOrders)
    .where(
      and(
        eq(schema.billingOrders.mode, mode),
        eq(schema.billingOrders.userId, user.id),
        sql`(${schema.billingOrders.paidUntil}>${Date.now()} OR (${schema.billingOrders.state}='complete' AND ${schema.billingOrders.status} IS NULL) OR ${schema.billingOrders.status} IN ('active','past_due','unpaid','trialing'))`,
      ),
    )
    .get();
  if (existing)
    throw new HttpError(409, 'Manage your existing subscription in Account.');
  const intent = String(data.intent || 'plans');
  if (!/^(plans|(?:pathway|prepare|refresh|plan)\/[a-z0-9-]{3,70})$/.test(intent))
    throw new HttpError(400, 'Invalid return action.');
  await database(env.DB)
    .insert(schema.billingOrders)
    .values({
      id: crypto.randomUUID(),
      mode: mode,
      userId: user.id,
      priceId: price.id,
      intent: intent,
      created: Date.now(),
    })
    .onConflictDoNothing()
    .run();
  const order = await database(env.DB)
    .select({
      id: schema.billingOrders.id,
      mode: schema.billingOrders.mode,
      user_id: schema.billingOrders.userId,
      price_id: schema.billingOrders.priceId,
      intent: schema.billingOrders.intent,
      state: schema.billingOrders.state,
      checkout_id: schema.billingOrders.checkoutId,
      checkout_url: schema.billingOrders.checkoutUrl,
      customer_id: schema.billingOrders.customerId,
      subscription_id: schema.billingOrders.subscriptionId,
      status: schema.billingOrders.status,
      paid_until: schema.billingOrders.paidUntil,
      created: schema.billingOrders.created,
    })
    .from(schema.billingOrders)
    .where(
      and(
        eq(schema.billingOrders.mode, mode),
        eq(schema.billingOrders.userId, user.id),
        eq(schema.billingOrders.state, 'pending'),
      ),
    )
    .get();
  if (!order || order.price_id !== price.id)
    throw new HttpError(
      409,
      'An earlier checkout is pending at a different price. Wait for it to expire.',
    );
  await database(env.DB)
    .update(schema.billingOrders)
    .set({ intent: intent })
    .where(eq(schema.billingOrders.id, order.id))
    .run();
  if (order.checkout_url) return checkoutResponse(order.checkout_url);
  let product = await database(env.DB)
    .select({ product_id: schema.billingProducts.productId })
    .from(schema.billingProducts)
    .where(
      and(
        eq(schema.billingProducts.mode, mode),
        eq(schema.billingProducts.priceId, price.id),
      ),
    )
    .get();
  if (!product) {
    const created = await provider(env, '/products', {
      key: 'vc-price-' + price.id,
      data: {
        name: 'VisaCompass Monthly',
        price: { currency: price.currency, price_type: 'fixed', amount: price.amount },
        billing_cycle: { interval: 'month', frequency: 1 },
      },
    });
    const id = created.product_id || created.id;
    if (!id) throw new HttpError(502, 'Bachs could not create the recurring price.');
    await database(env.DB)
      .insert(schema.billingProducts)
      .values({ mode: mode, priceId: price.id, productId: id })
      .onConflictDoNothing()
      .run();
    product = await database(env.DB)
      .select({ product_id: schema.billingProducts.productId })
      .from(schema.billingProducts)
      .where(
        and(
          eq(schema.billingProducts.mode, mode),
          eq(schema.billingProducts.priceId, price.id),
        ),
      )
      .get();
  }
  if (!product) throw new HttpError(502, 'The billing product could not be retrieved.');
  const productId = product.product_id;
  const origin = env.APP_ORIGIN || url.origin;
  const customer = await billingCustomer(env, user);
  const record = await provider(env, '/checkout-sessions', {
    key: 'vc-checkout-' + order.id,
    data: {
      customer: customer
        ? { customer_id: customer }
        : { email: user.email, name: user.name },
      billing_currency: price.currency,
      product_cart: [{ product_id: productId, quantity: 1 }],
      metadata: { vc_order_id: order.id },
      success_url: origin + '/billing-return/' + order.id,
      cancel_url: origin + '/account',
    },
  });
  const href = hostedUrl(record.checkout_url);
  if (!record.checkout_id)
    throw new HttpError(502, 'Bachs did not return a checkout ID.');
  await database(env.DB)
    .update(schema.billingOrders)
    .set({ checkoutId: record.checkout_id, checkoutUrl: href })
    .where(eq(schema.billingOrders.id, order.id))
    .run();
  return checkoutResponse(href);
}

export const createSubscriptionCheckout = endpoint(
  { member: true },
  async ({ request, env, user, url, country }) => {
    return checkout(request, env, user, url, country);
  },
);
