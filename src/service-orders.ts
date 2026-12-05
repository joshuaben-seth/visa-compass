import { body, first, HttpError, json, rows, write } from './http.ts';
import { ownerPlan, planDocuments } from './plans.ts';
import { billingMode } from './access.ts';
import { minor, decimal } from './service-money.ts';
import { availableQuote, checkoutReady } from './service-prices.ts';
import { provider as bachs, hostedUrl } from './bachs-client.ts';
import { Opaige, reviewPDF } from './opaige.ts';
import countries from './countries.json' with { type: 'json' };
const codes = new Set(countries.map((c) => c.code));
const statuses = "('quoted','checkout')";
export async function serviceList(env, user, plan) {
  const options = [];
  const ids = await rows(env.DB, 'SELECT id FROM visa_offers WHERE pathway_id=? AND enabled=1', plan.pathwayId);
  if (checkoutReady(env))
    for (const id of ['staff', ...ids.map((r) => r.id)]) {
      if (id !== 'staff' && !env.OPAIGE_API_KEY) continue;
      try {
        const q = await availableQuote(env, plan.id, id);
        options.push({ id, service: q.service, currency: q.currency, total: q.total });
      } catch (e) {
        if (!(e instanceof HttpError)) throw e;
      }
    }
  const history = await rows(
    env.DB,
    `SELECT id,service,state,quote,selection,expires,action_url,reason,result FROM service_orders
    WHERE plan_id=? AND user_id=? AND mode=? ORDER BY created DESC`,
    plan.id,
    user.id,
    billingMode(env),
  );
  return {
    options,
    orders: history.map((o) => {
      const q = JSON.parse(o.quote),
        selection = JSON.parse(o.selection);
      return {
        id: o.id,
        service: o.service,
        state: o.expires <= Date.now() && ['quoted', 'checkout'].includes(o.state) ? 'expired' : o.state,
        price: {
          total: q.total,
          currency: q.currency,
          government: q.government,
          serviceFee: decimal(minor(q.total, q.currency) - minor(q.government, q.currency), q.currency),
        },
        files: (selection.files || []).map((f) => f.name),
        expires: o.expires,
        action_url: o.action_url,
        reason: o.reason,
        result: o.result ? JSON.parse(o.result) : null,
      };
    }),
  };
}
async function selectionFor(env, user, plan, service, v) {
  if (v.consent !== true) throw new HttpError(400, 'Confirm what you are sharing before continuing.');
  const selection: any = { destination: plan.pathway.country_code, consentedAt: new Date().toISOString() };
  if (service !== 'filing') {
    if (!Array.isArray(v.files) || !v.files.length || v.files.length > 40)
      throw new HttpError(400, 'Choose between one and forty application files.');
    const available = await planDocuments(env, plan, user);
    selection.files = [...new Set(v.files)].map((id) => {
      const f = available.find((d) => d.id === id);
      if (!f) throw new HttpError(400, 'Choose files attached to this application.');
      return { id: f.id, name: f.name, mime: f.mime };
    });
  }
  if (service === 'staff') return selection;
  if (
    !['tourism', 'business', 'family', ...(service === 'review' ? ['study', 'transit'] : ['friends'])].includes(
      v.purpose,
    )
  )
    throw new HttpError(400, 'Choose your travel purpose.');
  selection.purpose = v.purpose;
  if (service === 'review') {
    if (!codes.has(v.from)) throw new HttpError(400, 'Choose the country where you will apply.');
    selection.from = v.from;
  } else {
    const validDate = (value) =>
      typeof value === 'string' &&
      /^\d{4}-\d\d-\d\d$/.test(value) &&
      Number.isFinite(Date.parse(value)) &&
      new Date(value).toISOString().slice(0, 10) === value;
    if (
      !validDate(v.depart) ||
      !validDate(v.returnDate) ||
      v.depart < new Date().toISOString().slice(0, 10) ||
      v.returnDate < v.depart
    )
      throw new HttpError(400, 'Choose valid trip dates.');
    if (
      !codes.has(v.nationality) ||
      typeof v.name !== 'string' ||
      !v.name.trim() ||
      v.name.length > 180 ||
      !user.email
    )
      throw new HttpError(400, 'Enter the applicant’s passport name and nationality.');
    Object.assign(selection, {
      name: v.name.trim(),
      nationality: v.nationality,
      email: user.email,
      depart: v.depart,
      returnDate: v.returnDate,
    });
  }
  return selection;
}
export async function serviceRoute(request, env, user, planId) {
  const plan = await ownerPlan(env, user, planId),
    mode = billingMode(env),
    now = Date.now();
  if (request.method === 'GET') return json(await serviceList(env, user, plan));
  if (request.method !== 'POST') throw new HttpError(405, 'Unsupported action.');
  const v = await body(request);
  if (v.action === 'cancel') {
    await write(
      env.DB,
      "UPDATE service_orders SET state='stale',invalidated=? WHERE id=? AND plan_id=? AND user_id=? AND mode=? AND state IN ('quoted','checkout')",
      now,
      v.id,
      planId,
      user.id,
      mode,
    );
    return json({ saved: true });
  }
  if (!checkoutReady(env)) throw new HttpError(503, 'Paid services are awaiting checkout configuration.');
  if (v.action === 'quote') {
    if (typeof v.offer !== 'string') throw new HttpError(400, 'Choose a service.');
    const q = await availableQuote(env, planId, v.offer);
    if (
      q.service === 'filing' &&
      (await first(
        env.DB,
        "SELECT 1 FROM service_orders WHERE mode=? AND plan_id=? AND service='filing' AND state='complete'",
        mode,
        planId,
      ))
    )
      throw new HttpError(409, 'This application already has a completed filing.');
    if (q.service !== 'staff' && !env.OPAIGE_API_KEY)
      throw new HttpError(503, 'The provider is awaiting configuration.');
    if (
      q.service === 'staff' &&
      (await first(
        env.DB,
        "SELECT id FROM document_reviews WHERE plan_id=? AND state IN ('queued','legacy_payment')",
        planId,
      ))
    )
      throw new HttpError(409, 'A staff review is already in progress.');
    if (minor(q.total, q.currency) <= 0) throw new HttpError(409, 'A payable price is required.');
    const selection =
        q.service === 'difference'
          ? { parent: v.offer.slice(11) }
          : await selectionFor(env, user, plan, q.service, v),
      id = crypto.randomUUID();
    if (q.service === 'filing') await new Opaige(env).wallet(q.route, q);
    if (q.service === 'review') {
      const pdf = await reviewPDF(env, user.id, selection.files);
      selection.pages = pdf.pages;
      await env.DOCUMENTS.put('review-orders/' + id, pdf.data);
    }
    try {
      const expiry =
        v.offer === 'staff' ? null : await first(env.DB, 'SELECT expires FROM visa_offers WHERE id=?', v.offer);
      const onlySource =
        q.service === 'staff'
          ? null
          : await first(
              env.DB,
              'SELECT max(s.expires) deadline FROM pathways p JOIN current_visa_sources s ON s.pathway_id=p.id WHERE p.id=? AND p.imported=1 AND s.enabled=1',
              plan.pathwayId,
            );
      const deadline = Math.min(
        now + 30 * 60000,
        expiry ? Date.parse(expiry.expires) : Infinity,
        onlySource?.deadline ? Date.parse(onlySource.deadline) : Infinity,
      );
      const results = await env.DB.batch([
        env.DB.prepare(
          "UPDATE service_orders SET state='expired' WHERE plan_id=? AND expires<=? AND state IN ('quoted','checkout')",
        ).bind(planId, now),
        env.DB.prepare(
          'INSERT OR IGNORE INTO service_orders(id,plan_id,user_id,mode,service,offer_id,quote,selection,expires,created) VALUES(?,?,?,?,?,?,?,?,?,?)',
        ).bind(
          id,
          planId,
          user.id,
          mode,
          q.service,
          v.offer,
          JSON.stringify(q),
          JSON.stringify(selection),
          deadline,
          now,
        ),
      ]);
      if (!results[1].meta.changes)
        throw new HttpError(409, 'An order for this service is already open. Check it in this application.');
    } catch (e) {
      if (q.service === 'review') await env.DOCUMENTS.delete('review-orders/' + id);
      throw e;
    }
    return json({ id }, 201);
  }
  if (v.action !== 'pay' || v.accepted !== true)
    throw new HttpError(400, 'Accept the displayed price before continuing.');
  const order = await first(
    env.DB,
    'SELECT * FROM service_orders WHERE id=? AND user_id=? AND plan_id=? AND mode=?',
    v.id,
    user.id,
    planId,
    mode,
  );
  if (!order || !['quoted', 'checkout'].includes(order.state) || order.expires <= now)
    throw new HttpError(409, 'This quote has changed or expired. Request a fresh price.');
  const q = await availableQuote(env, planId, order.offer_id);
  if (JSON.stringify(q) !== order.quote) {
    await write(
      env.DB,
      "UPDATE service_orders SET state='stale',invalidated=? WHERE id=? AND state IN ('quoted','checkout')",
      now,
      order.id,
    );
    throw new HttpError(409, 'The price has changed. Request a fresh quote to see the new total.');
  }
  if (q.service === 'filing') await new Opaige(env).wallet(q.route, q);
  if (order.checkout_url) return json({ url: order.checkout_url });
  const origin = env.APP_ORIGIN || new URL(request.url).origin,
    back = origin + '/#/plan/' + planId;
  const remote = await bachs(env, '/checkout-sessions', {
    key: 'vc-service-' + order.id,
    data: {
      pricing: { amount: q.total, currency: q.currency },
      billing_currency: q.currency,
      customer: { email: user.email, name: user.name },
      metadata: { vc_service_order: order.id },
      reference: order.id,
      success_url: back,
      cancel_url: back,
      expires_in_minutes: Math.max(1, Math.floor((order.expires - now) / 60000)),
    },
  });
  const href = hostedUrl(remote.checkout_url);
  if (!remote.checkout_id) throw new HttpError(502, 'Payment checkout could not be identified.');
  const saved = await write(
    env.DB,
    "UPDATE service_orders SET checkout_id=?,checkout_url=?,state='checkout' WHERE id=? AND state IN ('quoted','checkout') AND expires>?",
    remote.checkout_id,
    href,
    order.id,
    Date.now(),
  );
  if (!saved.meta.changes) throw new HttpError(409, 'The quote has changed. Review the new price before paying.');
  return json({ url: href });
}
export async function servicePaymentEvent(env, event) {
  const d = event.data,
    mode = billingMode(env);
  if (['refund.paid', 'refund.failed'].includes(event.type)) {
    const refund = await first(
      env.DB,
      'SELECT * FROM service_refunds WHERE mode=? AND charge_id=?',
      mode,
      d.charge_id ?? '',
    );
    if (!refund || d.reference !== refund.reference) return false;
    const success = event.type === 'refund.paid';
    await env.DB.batch([
      env.DB.prepare("UPDATE service_refunds SET state=? WHERE mode=? AND charge_id=? AND state!='paid'").bind(
        success ? 'paid' : 'failed',
        mode,
        d.charge_id,
      ),
      env.DB.prepare(
        "UPDATE service_orders SET state=?,reason=? WHERE id=? AND state IN ('refunding','refund_failed')",
      ).bind(
        success ? 'refunded' : 'refund_failed',
        success
          ? 'Bachs has sent the refund. Bank processing times vary.'
          : 'The refund needs attention from the team.',
        refund.order_id,
      ),
    ]);
    return true;
  }
  if (!['checkout.completed', 'checkout.expired', 'collection.succeeded'].includes(event.type)) return false;
  const id = d.metadata?.vc_service_order ?? d.reference ?? '';
  const o = await first(
    env.DB,
    'SELECT * FROM service_orders WHERE mode=? AND (checkout_id=? OR id=?)',
    mode,
    d.checkout_id ?? '',
    id,
  );
  if (!o) return false;
  if (o.checkout_id && d.checkout_id && o.checkout_id !== d.checkout_id)
    throw new Error('Conflicting checkout reference');
  if (event.type === 'checkout.expired') {
    await write(
      env.DB,
      "UPDATE service_orders SET state='expired' WHERE id=? AND state IN ('quoted','checkout')",
      o.id,
    );
    return true;
  }
  if (event.type !== 'collection.succeeded') return true;
  if (!d.charge_id || !d.checkout_id) throw new Error('Missing collection identifiers');
  if (
    o.charge_id === d.charge_id ||
    (await first(env.DB, 'SELECT 1 FROM service_refunds WHERE mode=? AND charge_id=?', mode, d.charge_id))
  )
    return true;
  const q = JSON.parse(o.quote),
    paidAt = Date.parse(d.succeeded_at ?? event.created_at);
  if (!Number.isFinite(paidAt)) throw new Error('Missing settlement time');
  const correct =
    d.status === 'SUCCEEDED' &&
    d.currency === q.currency &&
    minor(d.amount, d.currency) === minor(q.total, q.currency);
  if (
    correct &&
    !o.charge_id &&
    (await first(env.DB, 'SELECT 1 FROM plans WHERE id=? AND user_id=?', o.plan_id, o.user_id)) &&
    paidAt >= o.created - 1000 &&
    paidAt < Math.min(o.expires, o.invalidated ?? Infinity)
  ) {
    const [, claimed] = await env.DB.batch([
      env.DB.prepare(
        "UPDATE service_orders SET state='stale',invalidated=coalesce(invalidated,?) WHERE id!=? AND mode=? AND plan_id=? AND service=? AND created>=? AND state IN ('quoted','checkout') AND EXISTS (SELECT 1 FROM service_orders WHERE id=? AND charge_id IS NULL AND (invalidated IS NULL OR invalidated>?))",
      ).bind(paidAt, o.id, mode, o.plan_id, o.service, o.created, o.id, paidAt),
      env.DB.prepare(
        `UPDATE OR IGNORE service_orders SET state='paid',charge_id=?,checkout_id=? WHERE id=? AND charge_id IS NULL
        AND EXISTS (SELECT 1 FROM plans WHERE id=service_orders.plan_id AND user_id=service_orders.user_id) AND state IN ('quoted','checkout','stale','expired') AND (invalidated IS NULL OR invalidated>?)`,
      ).bind(d.charge_id, d.checkout_id, o.id, paidAt),
    ]);
    if (
      claimed.meta.changes ||
      (await first(env.DB, 'SELECT id FROM service_orders WHERE id=? AND charge_id=?', o.id, d.charge_id))
    )
      return true;
  }
  await env.DB.batch([
    env.DB.prepare(
      'INSERT OR IGNORE INTO service_refunds(mode,charge_id,order_id,reference) VALUES(?,?,?,?)',
    ).bind(mode, d.charge_id, o.id, 'vc-refund-' + d.charge_id),
    env.DB.prepare(
      "UPDATE service_orders SET state='refunding',reason='Your payment is being returned. You can request a fresh price.' WHERE id=? AND charge_id IS NULL",
    ).bind(o.id),
  ]);
  return true;
}
export async function sendRefunds(env) {
  const mode = billingMode(env);
  const now = Date.now();
  const pending = await rows(
    env.DB,
    "SELECT * FROM service_refunds WHERE mode=? AND state='pending' AND next_attempt<=? ORDER BY next_attempt,rowid LIMIT 15",
    mode,
    now,
  );
  for (const r of pending) {
    const claim = await write(
      env.DB,
      "UPDATE service_refunds SET next_attempt=?,attempts=attempts+1 WHERE mode=? AND charge_id=? AND state='pending' AND next_attempt<=?",
      now + 60000,
      mode,
      r.charge_id,
      now,
    );
    if (!claim.meta.changes) continue;
    try {
      const result = await bachs(env, '/refunds', {
        key: r.reference,
        data: { charge_id: r.charge_id, reference: r.reference, ...(r.amount ? { amount: r.amount } : {}) },
      });
      await write(
        env.DB,
        "UPDATE service_refunds SET state='sent',remote_id=? WHERE mode=? AND charge_id=? AND state='pending'",
        result.refund_id ?? result.id ?? null,
        mode,
        r.charge_id,
      );
    } catch {
      // Replay the same merchant reference after a network failure.
      await write(
        env.DB,
        "UPDATE service_refunds SET next_attempt=? WHERE mode=? AND charge_id=? AND state='pending'",
        now + Math.min(60, 2 ** Math.min(6, r.attempts)) * 60000,
        mode,
        r.charge_id,
      );
    }
  }
}
