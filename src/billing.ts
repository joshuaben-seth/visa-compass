import {provider,hostedUrl} from './bachs-client.ts';
import {serviceWork} from './service-work.ts';
import {sendRefunds,servicePaymentEvent} from './service-orders.ts';
import {milestone} from './analytics.ts';
import type { Env } from './env.ts';
import type { Member } from './types.ts';
import countryCatalog from './countries.json' with { type: 'json' };
import { body, first, HttpError, json, readBytes, rows, write } from './http.ts';
import { billingMode, subscribed } from './access.ts';

const marketQuery = 'SELECT p.*,m.country FROM billing_markets m JOIN billing_prices p ON p.id=m.price_id';
const orderQuery = 'SELECT o.*,p.amount,p.currency FROM billing_orders o JOIN billing_prices p ON p.id=o.price_id';
const supported = (env) =>
  new Set([
    'USD',
    ...(env.BACHS_RECURRING_CURRENCIES || '')
      .toUpperCase()
      .split(',')
      .map((value) => value.trim())
  ]);

async function quote(env: Env, country: unknown) {
  const offers = await rows(
    env.DB,
    marketQuery + " WHERE country IN (?, '*') ORDER BY country='*'",
    country || ''
  );
  return offers.find((offer) => supported(env).has(offer.currency)) ?? null;
}

async function publishPrice(request: Request, env: Env) {
  const input = await body(request);
  const countries = [
    ...new Set(
      String(input.countries || '')
        .toUpperCase()
        .trim()
        .split(/[\s,]+/)
    )
  ];
  const currency = String(input.currency || '').toUpperCase();
  if (
    !countries.length ||
    countries.length > 100 ||
    countries.some((code) => code !== '*' && !countryCatalog.some(country => country.code === code))
  )
    throw new HttpError(400, 'Choose a listed country or the default market.');
  if (!Intl.supportedValuesOf('currency').includes(currency) || (countries.includes('*') && currency !== 'USD'))
    throw new HttpError(400, 'Choose a valid currency. The default price must use USD.');
  const digits = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions()
    .maximumFractionDigits;
  const amount = String(input.amount);
  if (
    !/^\d{1,8}(?:\.\d{1,3})?$/.test(amount) ||
    Number(amount) <= 0 ||
    (amount.split('.')[1]?.length || 0) > digits
  )
    throw new HttpError(400, 'Enter a positive price at the currency’s precision.');
  if (!countries.includes('*') && !(await quote(env, '*')))
    throw new HttpError(409, 'Publish the default USD price first.');
  const id = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO billing_prices VALUES (?,?,?)').bind(id, currency, Number(amount).toFixed(digits)),
    ...countries.map((code) =>
      env.DB.prepare('INSERT OR REPLACE INTO billing_markets VALUES (?,?)').bind(code, id)
    )
  ]);
  return json({ id }, 201);
}

async function checkout(request: Request, env: Env, user: Member, url: URL) {
  const data = await body(request);
  const price = await quote(env, request.cf?.country);
  if (!price || price.id !== data.priceId) throw new HttpError(409, 'The price has changed. Refresh the offer.');
  if (!env.BACHS_WEBHOOK_SECRET) throw new HttpError(503, 'Checkout is awaiting webhook configuration.');
  const mode = billingMode(env);
  const existing = await first(
    env.DB,
    "SELECT id FROM billing_orders WHERE mode=? AND user_id=? AND (paid_until>? OR (state='complete' AND status IS NULL) OR status IN ('active','past_due','unpaid','trialing'))",
    mode,
    user.id,
    Date.now()
  );
  if (existing) throw new HttpError(409, 'Manage your existing subscription in Account.');
  const intent = String(data.intent || 'plans');
  if (!/^(plans|(?:pathway|prepare|refresh|plan)\/[a-z0-9-]{3,70})$/.test(intent))
    throw new HttpError(400, 'Invalid return action.');
  await write(
    env.DB,
    'INSERT OR IGNORE INTO billing_orders(id,mode,user_id,price_id,intent,created) VALUES(?,?,?,?,?,?)',
    crypto.randomUUID(),
    mode,
    user.id,
    price.id,
    intent,
    Date.now()
  );
  const order = await first(
    env.DB,
    "SELECT * FROM billing_orders WHERE mode=? AND user_id=? AND state='pending'",
    mode,
    user.id
  );
  if (!order || order.price_id !== price.id)
    throw new HttpError(409, 'An earlier checkout is pending at a different price. Wait for it to expire.');
  await write(env.DB, 'UPDATE billing_orders SET intent=? WHERE id=?', intent, order.id);
  if (order.checkout_url) return json({ url: order.checkout_url });
  let product = await first(
    env.DB,
    'SELECT product_id FROM billing_products WHERE mode=? AND price_id=?',
    mode,
    price.id
  );
  if (!product) {
    const created = await provider(env, '/products', {
      key: 'vc-price-' + price.id,
      data: {
        name: 'VisaCompass Monthly',
        price: { currency: price.currency, price_type: 'fixed', amount: price.amount },
        billing_cycle: { interval: 'month', frequency: 1 }
      }
    });
    const id = created.product_id || created.id;
    if (!id) throw new HttpError(502, 'Bachs could not create the recurring price.');
    await write(env.DB, 'INSERT OR IGNORE INTO billing_products VALUES (?,?,?)', mode, price.id, id);
    product = await first(
      env.DB,
      'SELECT product_id FROM billing_products WHERE mode=? AND price_id=?',
      mode,
      price.id
    );
  }
  const productId = product.product_id;
  const origin = env.APP_ORIGIN || url.origin;
  const record = await provider(env, '/checkout-sessions', {
    key: 'vc-checkout-' + order.id,
    data: {
      customer: { email: user.email, name: user.name },
      billing_currency: price.currency,
      product_cart: [{ product_id: productId, quantity: 1 }],
      metadata: { vc_order_id: order.id },
      success_url: origin + '/#/billing-return/' + order.id,
      cancel_url: origin + '/#/account'
    }
  });
  const href = hostedUrl(record.checkout_url);
  if (!record.checkout_id) throw new HttpError(502, 'Bachs did not return a checkout ID.');
  await write(
    env.DB,
    'UPDATE billing_orders SET checkout_id=?,checkout_url=? WHERE id=?',
    record.checkout_id,
    href,
    order.id
  );
  return json({ url: href });
}

export async function billing(request: Request, env: Env, user: Member, url: URL) {
  const path = url.pathname,
    method = request.method;
  if (path.startsWith('/api/admin/billing/')) {
    if (user?.role !== 'admin') throw new HttpError(403, 'Administrator access required.');
    if (path.endsWith('/prices') && method === 'POST') return publishPrice(request, env);
    if (path.endsWith('/prices') && method === 'GET')
      return json(await rows(env.DB, marketQuery + ' ORDER BY country'));
    if (path.endsWith('/preview') && method === 'GET')
      return json({ price: await quote(env, url.searchParams.get('country')?.toUpperCase()) });
  }
  if (!user?.email) throw new HttpError(401, 'Sign in with a verified email.');
  const mode = billingMode(env);
  if (path === '/api/billing/checkout' && method === 'POST') return checkout(request, env, user, url);
  const order = await first(
    env.DB,
    'SELECT * FROM billing_orders WHERE mode=? AND user_id=? ORDER BY paid_until DESC,created DESC LIMIT 1',
    mode,
    user.id
  );
  if (path === '/api/billing/status' && method === 'GET') {
    const pending = await first(
      env.DB,
      'SELECT intent,state,paid_until FROM billing_orders WHERE id=? AND mode=? AND user_id=?',
      url.searchParams.get('order'),
      mode,
      user.id
    );
    return json({
      paid: await subscribed(env, user),
      price: await quote(env, request.cf?.country),
      canManage: Boolean(order?.customer_id),
      order: pending
    });
  }
  if (path === '/api/billing/portal' && method === 'POST' && order?.customer_id) {
    const portal = await provider(
      env,
      '/customers/' + encodeURIComponent(order.customer_id) + '/portal-sessions',
      { method: 'POST' }
    );
    return json({ url: hostedUrl(portal.portal_url || portal.url) });
  }
  throw new HttpError(404, 'Billing action unavailable.');
}

async function authenticatedEvent(request: Request, env: Env) {
  if (!env.BACHS_WEBHOOK_SECRET) throw new HttpError(503, 'Webhook signing secret unavailable.');
  const raw = await readBytes(request, 256_000);
  const parts = (request.headers.get('X-Bachs-Signature-V2') || '').split(',').map((p) => p.trim());
  const timestamp = parts.find((part) => part.startsWith('t='))?.slice(2);
  const signatures = parts
    .filter((part) => /^v1=[a-f0-9]{64}$/i.test(part))
    .map((part) => Uint8Array.from(part.slice(3).match(/../g), (byte) => parseInt(String(byte), 16)));
  if (!/^\d+$/.test(timestamp || '') || Math.abs(Date.now() / 1000 - Number(timestamp)) > 300)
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
    ['verify']
  );
  if (
    !(await Promise.all(signatures.map((signature) => crypto.subtle.verify('HMAC', key, signature, bytes)))).some(
      Boolean
    )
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

export async function webhook(request: Request, env: Env, ctx: ExecutionContext) {
  const event = await authenticatedEvent(request, env);
  await write(
    env.DB,
    'INSERT OR IGNORE INTO billing_events(mode,id,payload) VALUES(?,?,?)',
    billingMode(env),
    event.id,
    JSON.stringify(event)
  );
  ctx.waitUntil(processEvents(env).then(()=>Promise.all([serviceWork(env),sendRefunds(env)])));
  return json({ received: true });
}

async function applyEvent(env: Env, event) {
  if(await servicePaymentEvent(env,event)) return;
  const { type, data } = event;
  const mode = billingMode(env);
  if (['checkout.completed', 'checkout.expired'].includes(type)) {
    const id = data.checkout_id;
    if (!id) throw new Error('Missing checkout identifier');
    const remote = await provider(env, '/checkout-sessions/' + encodeURIComponent(id));
    const order = await first(
      env.DB,
      orderQuery + ' WHERE o.mode=? AND (o.checkout_id=? OR o.id=?)',
      mode,
      id,
      remote.metadata?.vc_order_id || ''
    );
    if (!order) return;
    if (remote.status === 'expired') {
      await write(env.DB, "UPDATE billing_orders SET state='expired' WHERE id=? AND state='pending'", order.id);
      return;
    }
    if (remote.status !== 'completed' || !['paid', 'succeeded'].includes(remote.payment_status))
      throw new Error('Checkout awaiting confirmation');
    if (remote.currency !== order.currency || Number(remote.amount) !== Number(order.amount))
      throw new Error('Checkout quote mismatch');
    const customer = remote.customer?.customer_id || remote.customer?.id || remote.customer_id;
    const sub =
      remote.charge?.subscription_id ||
      remote.charge?.invoice?.subscription_id ||
      remote.subscription?.subscription_id ||
      remote.subscription?.id ||
      remote.subscription_id ||
      data.subscription?.subscription_id ||
      data.subscription?.id;
    await write(
      env.DB,
      "UPDATE billing_orders SET state='complete', checkout_id=?,customer_id=coalesce(?,customer_id),subscription_id=coalesce(?,subscription_id) WHERE id=?",
      id,
      customer || null,
      sub || null,
      order.id
    );
    return;
  }
  if (
    ![
      'invoice.paid',
      'invoice.payment_failed',
      'customer.subscription.created',
      'customer.subscription.updated',
      'customer.subscription.deleted'
    ].includes(type)
  )
    return;
  const invoice = type.startsWith('invoice.');
  const subId = invoice
    ? data.subscription?.subscription_id || data.subscription_id
    : data.subscription_id || data.id;
  if (!subId) return;
  const sub = await provider(env, '/subscriptions/' + encodeURIComponent(subId));
  const order = await first(
    env.DB,
    orderQuery + ' WHERE o.mode=? AND (o.subscription_id=? OR o.id=? OR o.checkout_id=?)',
    mode,
    subId,
    sub.metadata?.vc_order_id || '',
    sub.metadata?.checkout_id || ''
  );
  if (!order) throw new Error('Awaiting checkout association');
  if (order.subscription_id && order.subscription_id !== subId) throw new Error('Subscription identity mismatch');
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
    through = Date.parse(data.period_end);
    if (
      !data.invoice_id ||
      data.status !== 'paid' ||
      data.currency !== order.currency ||
      Number(data.amount_paid) !== Number(order.amount) ||
      Number(data.amount_remaining) !== 0 ||
      data.customer?.customer_id !== customer ||
      !(through > Date.parse(data.period_start))
    )
      throw new Error('Invoice mismatch');
  }
  const statements = [];
  if (through > Date.now()) {
    statements.push(
      env.DB.prepare(
        `UPDATE users SET free_application=NULL WHERE id=? AND NOT EXISTS
      (SELECT 1 FROM billing_orders WHERE user_id=? AND mode=? AND paid_until>?)`
      ).bind(order.user_id, order.user_id, mode, Date.now())
    );
  }
  statements.push(
    env.DB.prepare(
      `UPDATE billing_orders SET state='complete',subscription_id=?,customer_id=?,status=?,paid_until=max(paid_until,?) WHERE id=?`
    ).bind(subId, customer, sub.status, through, order.id)
  );
  if (through>0) statements.push(milestone(env,'Paid Subscription Started',mode+':'+order.user_id,order.user_id,{billing_mode:mode}));
  await env.DB.batch(statements);
}

export async function processEvents(env: Env) {
  const mode = billingMode(env);
  const events = await rows(
    env.DB,
    'SELECT * FROM billing_events WHERE mode=? AND done=0 AND retry_at<=? ORDER BY retry_at,rowid LIMIT 20',
    mode,
    Date.now()
  );
  for (const event of events) {
    const claim = await write(
      env.DB,
      'UPDATE billing_events SET retry_at=?,attempts=attempts+1 WHERE mode=? AND id=? AND done=0 AND retry_at=?',
      Date.now() + 60_000,
      mode,
      event.id,
      event.retry_at
    );
    if (!claim.meta.changes) continue;
    try {
      await applyEvent(env, JSON.parse(event.payload));
      await write(env.DB, "UPDATE billing_events SET done=1,payload='{}' WHERE mode=? AND id=?", mode, event.id);
    } catch {
      console.error('Bachs event awaiting retry', { event: event.id, attempt: event.attempts + 1 });
      await write(
        env.DB,
        'UPDATE billing_events SET retry_at=? WHERE mode=? AND id=?',
        Date.now() + Math.min(3600, 5 * 2 ** Math.min(10, event.attempts)) * 1000,
        mode,
        event.id
      );
    }
  }
}
