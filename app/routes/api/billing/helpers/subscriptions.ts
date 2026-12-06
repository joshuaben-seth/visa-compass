import { milestone } from '@/routes/api/analytics/helpers/index.ts';
import { billingMode } from '@/routes/api/billing/helpers/access.ts';
import { provider } from '@/routes/api/billing/helpers/client.ts';
import { servicePaymentEvent } from '@/routes/api/plans/helpers/orders.ts';
import { HttpError, readBytes } from '@/routes/api/shared/http.ts';
import { atomicBatch } from '@db/batch.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import type { BachsEvent } from '@shared/provider-types.ts';
import { type Member } from '@shared/types.ts';
import { type Env } from '@workers/env.ts';
import { and, asc, desc, eq, gt, lte, notExists, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import { alias } from 'drizzle-orm/sqlite-core';
export const billingOrdersO = alias(schema.billingOrders, 'o');
export const billingPricesP = alias(schema.billingPrices, 'p');
export const billingMarketsM = alias(schema.billingMarkets, 'm');

export const supported = (env: Env) =>
  new Set([
    'USD',
    ...(env.BACHS_RECURRING_CURRENCIES || '')
      .toUpperCase()
      .split(',')
      .map((value) => value.trim()),
  ]);

export async function quote(env: Env, country: unknown) {
  const market = typeof country === 'string' ? country.trim().toUpperCase() : '';
  const offers = await database(env.DB)
    .select({
      id: billingPricesP.id,
      currency: billingPricesP.currency,
      amount: billingPricesP.amount,
      country: billingMarketsM.country,
    })
    .from(billingMarketsM)
    .innerJoin(billingPricesP, eq(billingPricesP.id, billingMarketsM.priceId))
    .where(
      sql`${billingMarketsM.country} IN (${/^[A-Z]{2}$/.test(market) ? market : ''}, '*')`,
    )
    .orderBy(asc(sql`${billingMarketsM.country}='*'`))
    .all();
  return offers[0] ?? null;
}

export async function authenticatedEvent(request: Request, env: Env) {
  if (!env.BACHS_WEBHOOK_SECRET)
    throw new HttpError(503, 'Webhook signing secret unavailable.');
  const raw = await readBytes(request, 256_000);
  const parts = (request.headers.get('X-Bachs-Signature-V2') || '')
    .split(',')
    .map((p) => p.trim());
  const timestamp = parts.find((part) => part.startsWith('t='))?.slice(2);
  const signatures = parts
    .filter((part) => /^v1=[a-f0-9]{64}$/i.test(part))
    .map((part) =>
      Uint8Array.from(part.slice(3).match(/../g) ?? [], (byte) =>
        parseInt(String(byte), 16),
      ),
    );
  if (
    !/^\d+$/.test(timestamp || '') ||
    Math.abs(Date.now() / 1000 - Number(timestamp)) > 300
  )
    throw new HttpError(401, 'Invalid webhook timestamp.');
  const encoder = new TextEncoder();
  const prefix = encoder.encode(timestamp + '.');
  const bytes = new Uint8Array(prefix.length + raw.length);
  bytes.set(prefix);
  bytes.set(raw, prefix.length);
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(env.BACHS_WEBHOOK_SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify'],
  );
  if (
    !(
      await Promise.all(
        signatures.map((signature) =>
          crypto.subtle.verify('HMAC', key, signature, bytes),
        ),
      )
    ).some(Boolean)
  )
    throw new HttpError(401, 'Invalid webhook signature.');
  let event;
  try {
    event = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    throw new HttpError(400, 'Invalid event payload.');
  }
  if (typeof event?.id !== 'string' || typeof event.type !== 'string' || !event.data)
    throw new HttpError(400, 'Incomplete event.');
  return event;
}

export async function applyEvent(env: Env, event: BachsEvent) {
  if (await servicePaymentEvent(env, event)) return;
  const { type, data } = event;
  const mode = billingMode(env);
  if (['checkout.completed', 'checkout.expired'].includes(type)) {
    const id = data.checkout_id;
    if (!id) throw new Error('Missing checkout identifier');
    const remote = await provider(env, '/checkout-sessions/' + encodeURIComponent(id));
    const order = await database(env.DB)
      .select({
        id: billingOrdersO.id,
        mode: billingOrdersO.mode,
        user_id: billingOrdersO.userId,
        price_id: billingOrdersO.priceId,
        intent: billingOrdersO.intent,
        state: billingOrdersO.state,
        checkout_id: billingOrdersO.checkoutId,
        checkout_url: billingOrdersO.checkoutUrl,
        customer_id: billingOrdersO.customerId,
        subscription_id: billingOrdersO.subscriptionId,
        status: billingOrdersO.status,
        paid_until: billingOrdersO.paidUntil,
        created: billingOrdersO.created,
        amount: billingPricesP.amount,
        currency: billingPricesP.currency,
      })
      .from(billingOrdersO)
      .innerJoin(billingPricesP, eq(billingPricesP.id, billingOrdersO.priceId))
      .where(
        and(
          eq(billingOrdersO.mode, mode),
          sql`(${billingOrdersO.checkoutId}=${id} OR ${billingOrdersO.id}=${remote.metadata?.vc_order_id || ''})`,
        ),
      )
      .get();
    if (!order) return;
    if (remote.status === 'expired') {
      await database(env.DB)
        .update(schema.billingOrders)
        .set({ state: 'expired' })
        .where(
          and(
            eq(schema.billingOrders.id, order.id),
            eq(schema.billingOrders.state, 'pending'),
          ),
        )
        .run();
      return;
    }
    if (
      remote.status !== 'completed' ||
      !['paid', 'succeeded'].includes(remote.payment_status ?? '')
    )
      throw new Error('Checkout awaiting confirmation');
    if (
      remote.currency !== order.currency ||
      Number(remote.amount) !== Number(order.amount)
    )
      throw new Error('Checkout quote mismatch');
    const customer =
      remote.customer?.customer_id || remote.customer?.id || remote.customer_id;
    const sub =
      remote.charge?.subscription_id ||
      remote.charge?.invoice?.subscription_id ||
      remote.subscription?.subscription_id ||
      remote.subscription?.id ||
      remote.subscription_id ||
      data.subscription?.subscription_id ||
      data.subscription?.id;
    await database(env.DB)
      .update(schema.billingOrders)
      .set({
        state: 'complete',
        checkoutId: id,
        customerId: sql`coalesce(${customer || null},${schema.billingOrders.customerId})`,
        subscriptionId: sql`coalesce(${sub || null},${schema.billingOrders.subscriptionId})`,
      })
      .where(eq(schema.billingOrders.id, order.id))
      .run();
    return;
  }
  if (
    ![
      'invoice.paid',
      'invoice.payment_failed',
      'customer.subscription.created',
      'customer.subscription.updated',
      'customer.subscription.deleted',
    ].includes(type)
  )
    return;
  const invoice = type.startsWith('invoice.');
  const subId = invoice
    ? data.subscription?.subscription_id || data.subscription_id
    : data.subscription_id || data.id;
  if (!subId) return;
  const sub = await provider(env, '/subscriptions/' + encodeURIComponent(subId));
  const order = await database(env.DB)
    .select({
      id: billingOrdersO.id,
      mode: billingOrdersO.mode,
      user_id: billingOrdersO.userId,
      price_id: billingOrdersO.priceId,
      intent: billingOrdersO.intent,
      state: billingOrdersO.state,
      checkout_id: billingOrdersO.checkoutId,
      checkout_url: billingOrdersO.checkoutUrl,
      customer_id: billingOrdersO.customerId,
      subscription_id: billingOrdersO.subscriptionId,
      status: billingOrdersO.status,
      paid_until: billingOrdersO.paidUntil,
      created: billingOrdersO.created,
      amount: billingPricesP.amount,
      currency: billingPricesP.currency,
    })
    .from(billingOrdersO)
    .innerJoin(billingPricesP, eq(billingPricesP.id, billingOrdersO.priceId))
    .where(
      and(
        eq(billingOrdersO.mode, mode),
        sql`(${billingOrdersO.subscriptionId}=${subId} OR ${billingOrdersO.id}=${sub.metadata?.vc_order_id || ''} OR ${billingOrdersO.checkoutId}=${sub.metadata?.checkout_id || ''})`,
      ),
    )
    .get();
  if (!order) throw new Error('Awaiting checkout association');
  if (order.subscription_id && order.subscription_id !== subId)
    throw new Error('Subscription identity mismatch');
  const customer = sub.customer?.customer_id || sub.customer?.id;
  if (
    !customer ||
    (order.customer_id && order.customer_id !== customer) ||
    sub.currency !== order.currency ||
    Number(sub.amount) !== Number(order.amount)
  )
    throw new Error('Subscription mismatch');
  let through = 0;
  if (type === 'invoice.paid') {
    through = Date.parse(data.period_end ?? '');
    if (
      !data.invoice_id ||
      data.status !== 'paid' ||
      data.currency !== order.currency ||
      Number(data.amount_paid) !== Number(order.amount) ||
      Number(data.amount_remaining) !== 0 ||
      data.customer?.customer_id !== customer ||
      !(through > Date.parse(data.period_start ?? ''))
    )
      throw new Error('Invoice mismatch');
  }
  const statements: BatchItem<'sqlite'>[] = [];
  if (through > Date.now()) {
    statements.push(
      database(env.DB)
        .update(schema.users)
        .set({ freeApplication: null })
        .where(
          and(
            eq(schema.users.id, order.user_id),
            notExists(
              database(env.DB)
                .select({ id: schema.billingOrders.id })
                .from(schema.billingOrders)
                .where(
                  and(
                    eq(schema.billingOrders.userId, order.user_id),
                    eq(schema.billingOrders.mode, mode),
                    gt(schema.billingOrders.paidUntil, Date.now()),
                  ),
                ),
            ),
          ),
        ),
    );
  }
  statements.push(
    database(env.DB)
      .update(schema.billingOrders)
      .set({
        state: 'complete',
        subscriptionId: subId,
        customerId: customer,
        status: sub.status,
        paidUntil: sql`max(${schema.billingOrders.paidUntil},${through})`,
      })
      .where(eq(schema.billingOrders.id, order.id)),
  );
  if (through > 0)
    statements.push(
      milestone(
        env,
        'Paid Subscription Started',
        mode + ':' + order.user_id,
        order.user_id,
        { billing_mode: mode },
      ),
    );
  await atomicBatch(database(env.DB), statements);
}

export async function processEvents(env: Env) {
  const mode = billingMode(env);
  const events = await database(env.DB)
    .select({
      mode: schema.billingEvents.mode,
      id: schema.billingEvents.id,
      payload: schema.billingEvents.payload,
      attempts: schema.billingEvents.attempts,
      retry_at: schema.billingEvents.retryAt,
      done: schema.billingEvents.done,
    })
    .from(schema.billingEvents)
    .where(
      and(
        eq(schema.billingEvents.mode, mode),
        eq(schema.billingEvents.done, 0),
        lte(schema.billingEvents.retryAt, Date.now()),
      ),
    )
    .orderBy(asc(schema.billingEvents.retryAt), asc(sql`rowid`))
    .limit(20)
    .all();
  for (const event of events) {
    const claim = await database(env.DB)
      .update(schema.billingEvents)
      .set({
        retryAt: Date.now() + 60_000,
        attempts: sql`${schema.billingEvents.attempts}+1`,
      })
      .where(
        and(
          eq(schema.billingEvents.mode, mode),
          eq(schema.billingEvents.id, event.id),
          eq(schema.billingEvents.done, 0),
          eq(schema.billingEvents.retryAt, event.retry_at),
        ),
      )
      .run();
    if (!claim.meta.changes) continue;
    try {
      await applyEvent(env, JSON.parse(event.payload));
      await database(env.DB)
        .update(schema.billingEvents)
        .set({ done: 1, payload: '{}' })
        .where(
          and(
            eq(schema.billingEvents.mode, mode),
            eq(schema.billingEvents.id, event.id),
          ),
        )
        .run();
    } catch {
      console.error('Bachs event awaiting retry', {
        event: event.id,
        attempt: event.attempts + 1,
      });
      await database(env.DB)
        .update(schema.billingEvents)
        .set({
          retryAt:
            Date.now() + Math.min(3600, 5 * 2 ** Math.min(10, event.attempts)) * 1000,
        })
        .where(
          and(
            eq(schema.billingEvents.mode, mode),
            eq(schema.billingEvents.id, event.id),
          ),
        )
        .run();
    }
  }
}

export async function latestSubscription(env: Env, user: Member) {
  if (!user?.email) throw new HttpError(401, 'Sign in with a verified email.');
  return database(env.DB)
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
        eq(schema.billingOrders.mode, billingMode(env)),
        eq(schema.billingOrders.userId, user.id),
      ),
    )
    .orderBy(desc(schema.billingOrders.paidUntil), desc(schema.billingOrders.created))
    .limit(1)
    .get();
}
