import { billingCustomer } from '@/routes/api/billing/helpers/customers.ts';
import { releaseCardPayment, savedCardReference } from './saved-card-payment.ts';
import { reviewProviders } from '@/routes/api/support/helpers/review-jobs.ts';
import { billingMode } from '@/routes/api/billing/helpers/access.ts';
import { provider as bachs } from '@/routes/api/billing/helpers/client.ts';
import { decimal, minor } from '@/routes/api/billing/helpers/money.ts';
import { planDocuments } from '@/routes/api/plans/helpers/applications.ts';
import {
  availableQuote,
  checkoutReady,
} from '@/routes/api/providers/helpers/pricing.ts';
import { HttpError } from '@/routes/api/shared/http.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import countries from '@shared/countries.json';
import type { Plan, ServiceQuote, ServiceSelection } from '@shared/domain.ts';
import type { BachsEvent, BachsResponse } from '@shared/provider-types.ts';
import type { Member } from '@shared/types.ts';
import type { Env } from '@workers/env.ts';
import {
  and,
  asc,
  desc,
  eq,
  exists,
  gt,
  gte,
  inArray,
  isNull,
  lte,
  ne,
  notExists,
  or,
  sql,
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import type { ServicePayload } from './payloads.ts';
export const otherOrder = alias(schema.serviceOrders, 'other_order');
export const pathwaysP = alias(schema.pathways, 'p');
export const currentVisaSourcesS = schema.currentVisaSources;

export const codes = new Set(countries.map((c) => c.code));

export async function serviceList(env: Env, user: Member, plan: Plan) {
  const options = [];
  const ids = await database(env.DB)
    .select({ id: schema.visaOffers.id })
    .from(schema.visaOffers)
    .where(
      and(
        eq(schema.visaOffers.pathwayId, plan.pathwayId),
        eq(schema.visaOffers.enabled, 1),
        eq(schema.visaOffers.service, 'filing'),
      ),
    )
    .all();
  if (checkoutReady(env, 'staff'))
    for (const id of ['staff', ...ids.map((r) => r.id)]) {
      if (id !== 'staff' && (!checkoutReady(env) || !env.OPAIGE_API_KEY)) continue;
      try {
        const q = await availableQuote(env, plan.id, id);
        options.push({
          id,
          service: q.service,
          currency: q.currency,
          total: q.total,
          repeat: q.repeat,
          recheck: q.recheck,
        });
      } catch (e) {
        if (!(e instanceof HttpError)) throw e;
      }
    }
  const history = await database(env.DB)
    .select({
      id: schema.serviceOrders.id,
      service: schema.serviceOrders.service,
      state: schema.serviceOrders.state,
      quote: schema.serviceOrders.quote,
      selection: schema.serviceOrders.selection,
      expires: schema.serviceOrders.expires,
      payment_route: schema.serviceOrders.paymentRoute,
      action_url: schema.serviceOrders.actionUrl,
      reason: schema.serviceOrders.reason,
    })
    .from(schema.serviceOrders)
    .where(
      and(
        eq(schema.serviceOrders.planId, plan.id),
        eq(schema.serviceOrders.userId, user.id),
        eq(schema.serviceOrders.mode, billingMode(env)),
      ),
    )
    .orderBy(desc(schema.serviceOrders.created))
    .all();
  return {
    options,
    hasBillingCustomer: Boolean(await billingCustomer(env, user)),
    providerAvailable: (await reviewProviders(env)).some((provider) =>
      provider.purposes.includes(plan.pathway.category),
    ),
    orders: history.map((o) => {
      const q = JSON.parse(o.quote) as ServiceQuote;
      const selection = JSON.parse(o.selection) as ServiceSelection;
      return {
        id: o.id,
        service: o.service,
        paymentRoute: o.payment_route,
        state:
          o.expires <= Date.now() &&
          o.payment_route !== 'card' &&
          ['quoted', 'checkout'].includes(o.state)
            ? 'expired'
            : o.state,
        price: {
          total: q.total,
          currency: q.currency,
          government: q.government,
          serviceFee: decimal(
            minor(q.total, q.currency) - minor(q.government, q.currency),
            q.currency,
          ),
        },
        files: (selection.files || []).map((f) => f.name),
        expires: o.expires,
        action_url: o.action_url,
        reason: o.reason,
      };
    }),
  };
}

export async function selectionFor(
  env: Env,
  user: Member,
  plan: Plan,
  service: string,
  v: ServicePayload,
) {
  if (v.consent !== true)
    throw new HttpError(400, 'Confirm what you are sharing before continuing.');
  const selection: ServiceSelection = {
    files: [],
    destination: plan.pathway.country_code,
    consentedAt: new Date().toISOString(),
  };
  if (service !== 'filing') {
    if (!Array.isArray(v.files) || !v.files.length || v.files.length > 40)
      throw new HttpError(400, 'Choose between one and forty application files.');
    const available = await planDocuments(env, plan, user);
    selection.files = [...new Set(v.files)].map((id) => {
      const f = available.find((d) => d.id === id);
      if (!f) throw new HttpError(400, 'Choose files attached to this application.');
      const items = plan.pathway.requirements
        .filter((item) =>
          available.some((file) => file.id === id && file.item_id === item.id),
        )
        .map(({ id, label }) => ({ id, label }));
      return { id: f.id, name: f.name, mime: f.mime, items };
    });
  }
  if (service === 'staff') {
    if (!v.providerConsent) return selection;
    selection.providerConsent = true;
    selection.category = plan.pathway.category;
  }
  if (
    ![
      'tourism',
      'business',
      'family',
      ...(service === 'staff' ? ['study', 'transit'] : ['friends']),
    ].includes(v.purpose ?? '')
  )
    throw new HttpError(400, 'Choose your travel purpose.');
  selection.purpose = v.purpose;
  if (service === 'staff') {
    if (!v.from || !codes.has(v.from))
      throw new HttpError(400, 'Choose the country where you will apply.');
    selection.from = v.from;
    if (v.depart || v.returnDate) {
      const dates = [v.depart, v.returnDate];
      if (
        dates.some(
          (date) =>
            !date ||
            !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
            !Number.isFinite(Date.parse(date)) ||
            new Date(date).toISOString().slice(0, 10) !== date,
        ) ||
        v.returnDate! < v.depart!
      )
        throw new HttpError(
          400,
          'Enter both valid trip dates, with return on or after departure.',
        );
      selection.depart = v.depart;
      selection.returnDate = v.returnDate;
    }
  } else {
    const validDate = (value: unknown): value is string =>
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
      !v.nationality ||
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

export async function servicePaymentEvent(env: Env, event: BachsEvent) {
  const d = event.data;
  const mode = billingMode(env);
  if (['refund.paid', 'refund.failed'].includes(event.type)) {
    if (!d.charge_id) return false;
    const refund = await database(env.DB)
      .select({
        mode: schema.serviceRefunds.mode,
        charge_id: schema.serviceRefunds.chargeId,
        order_id: schema.serviceRefunds.orderId,
        state: schema.serviceRefunds.state,
        remote_id: schema.serviceRefunds.remoteId,
        reference: schema.serviceRefunds.reference,
        amount: schema.serviceRefunds.amount,
        next_attempt: schema.serviceRefunds.nextAttempt,
        attempts: schema.serviceRefunds.attempts,
      })
      .from(schema.serviceRefunds)
      .where(
        and(
          eq(schema.serviceRefunds.mode, mode),
          eq(schema.serviceRefunds.chargeId, d.charge_id ?? ''),
        ),
      )
      .get();
    if (!refund || d.reference !== refund.reference) return false;
    const success = event.type === 'refund.paid';
    await database(env.DB).batch([
      database(env.DB)
        .update(schema.serviceRefunds)
        .set({ state: success ? 'paid' : 'failed' })
        .where(
          and(
            eq(schema.serviceRefunds.mode, mode),
            eq(schema.serviceRefunds.chargeId, d.charge_id),
            ne(schema.serviceRefunds.state, 'paid'),
          ),
        ),
      database(env.DB)
        .update(schema.serviceOrders)
        .set({
          state: success ? 'refunded' : 'refund_failed',
          reason: success
            ? 'Bachs has sent the refund. Bank processing times vary.'
            : 'The refund needs attention from the team.',
        })
        .where(
          and(
            eq(schema.serviceOrders.id, refund.order_id),
            sql`${schema.serviceOrders.state} IN ('refunding','refund_failed')`,
          ),
        ),
    ]);
    return true;
  }
  if (
    ![
      'checkout.completed',
      'checkout.expired',
      'collection.succeeded',
      'collection.failed',
    ].includes(event.type)
  )
    return false;
  let reference = d.reference;
  let payment: BachsResponse | undefined;
  if (
    !reference &&
    !d.checkout_id &&
    d.charge_id &&
    event.type.startsWith('collection.')
  ) {
    const pending = await database(env.DB)
      .select({ id: schema.serviceOrders.id })
      .from(schema.serviceOrders)
      .where(
        and(
          eq(schema.serviceOrders.mode, mode),
          eq(schema.serviceOrders.paymentRoute, 'card'),
          eq(schema.serviceOrders.state, 'checkout'),
        ),
      )
      .get();
    if (pending) {
      payment = await bachs(env, '/payments/' + encodeURIComponent(d.charge_id));
      reference = payment.reference;
    }
  }
  const cardReference =
    !d.checkout_id && reference?.startsWith(savedCardReference) ? reference : undefined;
  const id = cardReference
    ? cardReference.slice(savedCardReference.length)
    : (d.metadata?.vc_service_order ?? reference ?? '');
  if ((!id && !d.checkout_id) || (event.type === 'collection.failed' && !cardReference))
    return false;
  const o = await database(env.DB)
    .select({
      id: schema.serviceOrders.id,
      plan_id: schema.serviceOrders.planId,
      user_id: schema.serviceOrders.userId,
      service: schema.serviceOrders.service,
      quote: schema.serviceOrders.quote,
      expires: schema.serviceOrders.expires,
      created: schema.serviceOrders.created,
      checkout_id: schema.serviceOrders.checkoutId,
      charge_id: schema.serviceOrders.chargeId,
      payment_route: schema.serviceOrders.paymentRoute,
      invalidated: schema.serviceOrders.invalidated,
    })
    .from(schema.serviceOrders)
    .where(
      and(
        eq(schema.serviceOrders.mode, mode),
        sql`(${schema.serviceOrders.checkoutId}=${d.checkout_id ?? ''} OR ${schema.serviceOrders.id}=${id})`,
      ),
    )
    .get();
  if (!o) return false;
  const isCard = Boolean(cardReference && o.payment_route === 'card');
  if (event.type === 'collection.failed') {
    if (isCard) await releaseCardPayment(env, o.id);
    return true;
  }
  if (o.checkout_id && d.checkout_id && o.checkout_id !== d.checkout_id)
    throw new Error('Conflicting checkout reference');
  if (event.type === 'checkout.expired') {
    await database(env.DB)
      .update(schema.serviceOrders)
      .set({ state: 'expired' })
      .where(
        and(
          eq(schema.serviceOrders.id, o.id),
          sql`${schema.serviceOrders.state} IN ('quoted','checkout')`,
        ),
      )
      .run();
    return true;
  }
  if (event.type !== 'collection.succeeded') return true;
  if (!d.charge_id || (!d.checkout_id && !cardReference))
    throw new Error('Missing collection identifiers');
  const appliedCharge = database(env.DB)
    .select({ id: otherOrder.id })
    .from(otherOrder)
    .where(and(eq(otherOrder.mode, mode), eq(otherOrder.chargeId, d.charge_id)));
  const scheduledRefund = database(env.DB)
    .select({ order: schema.serviceRefunds.orderId })
    .from(schema.serviceRefunds)
    .where(
      and(
        eq(schema.serviceRefunds.mode, mode),
        eq(schema.serviceRefunds.chargeId, d.charge_id),
      ),
    );
  if ((await appliedCharge.get()) || (await scheduledRefund.get())) return true;
  const q = JSON.parse(o.quote) as ServiceQuote;
  const paidAt = Date.parse(d.succeeded_at ?? event.created_at ?? '');
  if (!Number.isFinite(paidAt)) throw new Error('Missing settlement time');
  const fee =
    isCard && d.fee_bearer === 'customer' && d.processing_fee_currency === d.currency
      ? minor(d.processing_fee ?? '0', d.currency ?? q.currency)
      : 0;
  let amountMatches = false;
  if (d.currency === q.currency) {
    amountMatches = minor(d.amount, q.currency) - fee === minor(q.total, q.currency);
  } else if (isCard && d.status === 'SUCCEEDED') {
    // A converted collection reports the card currency. Check the requested amount
    // on the Bachs payment before fulfilling the original quote.
    payment ??= await bachs(env, '/payments/' + encodeURIComponent(d.charge_id));
    if (payment.reference !== cardReference || payment.status !== 'succeeded')
      throw new Error('Saved-card settlement awaiting confirmation');
    amountMatches =
      payment.currency === q.currency &&
      minor(payment.amount, q.currency) === minor(q.total, q.currency);
  }
  const correct =
    d.status === 'SUCCEEDED' && (!cardReference || isCard) && amountMatches;
  if (
    correct &&
    !o.charge_id &&
    (await database(env.DB)
      .select({ '1': sql<number>`${1}`.as('1') })
      .from(schema.plans)
      .where(and(eq(schema.plans.id, o.plan_id), eq(schema.plans.userId, o.user_id)))
      .get()) &&
    paidAt >= o.created - 1000 &&
    paidAt < Math.min(isCard ? Infinity : o.expires, o.invalidated ?? Infinity)
  ) {
    const [, claimed] = await database(env.DB).batch([
      database(env.DB)
        .update(schema.serviceOrders)
        .set({
          state: 'stale',
          invalidated: sql`coalesce(${schema.serviceOrders.invalidated},${paidAt})`,
        })
        .where(
          and(
            ne(schema.serviceOrders.id, o.id),
            eq(schema.serviceOrders.mode, mode),
            eq(schema.serviceOrders.planId, o.plan_id),
            eq(schema.serviceOrders.service, o.service),
            gte(schema.serviceOrders.created, o.created),
            inArray(schema.serviceOrders.state, ['quoted', 'checkout']),
            notExists(appliedCharge),
            notExists(scheduledRefund),
            exists(
              database(env.DB)
                .select({ id: otherOrder.id })
                .from(otherOrder)
                .where(
                  and(
                    eq(otherOrder.id, o.id),
                    isNull(otherOrder.chargeId),
                    or(
                      isNull(otherOrder.invalidated),
                      gt(otherOrder.invalidated, paidAt),
                    ),
                  ),
                ),
            ),
          ),
        ),
      database(env.DB)
        .update(schema.serviceOrders)
        .set({
          state: 'paid',
          chargeId: d.charge_id,
          checkoutId: d.checkout_id ?? null,
          reason: null,
        })
        .where(
          and(
            eq(schema.serviceOrders.id, o.id),
            isNull(schema.serviceOrders.chargeId),
            exists(
              database(env.DB)
                .select({ id: schema.plans.id })
                .from(schema.plans)
                .where(
                  and(
                    eq(schema.plans.id, schema.serviceOrders.planId),
                    eq(schema.plans.userId, schema.serviceOrders.userId),
                  ),
                ),
            ),
            inArray(schema.serviceOrders.state, [
              'quoted',
              'checkout',
              'stale',
              'expired',
            ]),
            or(
              isNull(schema.serviceOrders.invalidated),
              gt(schema.serviceOrders.invalidated, paidAt),
            ),
            notExists(appliedCharge),
            notExists(scheduledRefund),
            notExists(
              database(env.DB)
                .select({ id: otherOrder.id })
                .from(otherOrder)
                .where(
                  and(
                    ne(otherOrder.id, o.id),
                    eq(otherOrder.mode, mode),
                    eq(otherOrder.planId, o.plan_id),
                    eq(otherOrder.service, o.service),
                    inArray(otherOrder.state, [
                      'paid',
                      'staff_queue',
                      'applicant',
                      'awaiting_funds',
                      'fee_due',
                      'attention',
                      'extra_fee',
                      'reconciling',
                    ]),
                  ),
                ),
            ),
          ),
        ),
    ]);
    if (
      claimed.meta.changes ||
      (await database(env.DB)
        .select({ id: schema.serviceOrders.id })
        .from(schema.serviceOrders)
        .where(
          and(
            eq(schema.serviceOrders.id, o.id),
            eq(schema.serviceOrders.chargeId, d.charge_id),
          ),
        )
        .get())
    )
      return true;
  }
  await database(env.DB).batch([
    database(env.DB)
      .insert(schema.serviceRefunds)
      .select(
        database(env.DB)
          .select({
            mode: schema.serviceOrders.mode,
            chargeId: sql<string>`${d.charge_id}`.as('charge_id'),
            orderId: schema.serviceOrders.id,
            state: sql<string>`'pending'`.as('state'),
            remoteId: sql<null>`null`.as('remote_id'),
            reference: sql<string>`${'vc-refund-' + d.charge_id}`.as('reference'),
            amount: sql<null>`null`.as('amount'),
            nextAttempt: sql<number>`0`.as('next_attempt'),
            attempts: sql<number>`0`.as('attempts'),
          })
          .from(schema.serviceOrders)
          .where(and(eq(schema.serviceOrders.id, o.id), notExists(appliedCharge))),
      )
      .onConflictDoNothing(),
    database(env.DB)
      .update(schema.serviceOrders)
      .set({
        state: 'refunding',
        reason: 'Your payment is being returned. You can request a fresh price.',
      })
      .where(
        and(
          eq(schema.serviceOrders.id, o.id),
          isNull(schema.serviceOrders.chargeId),
          cardReference ? eq(schema.serviceOrders.paymentRoute, 'card') : undefined,
          inArray(schema.serviceOrders.id, scheduledRefund),
        ),
      ),
  ]);
  return true;
}

export async function sendRefunds(env: Env) {
  const mode = billingMode(env);
  const now = Date.now();
  const pending = await database(env.DB)
    .select({
      mode: schema.serviceRefunds.mode,
      charge_id: schema.serviceRefunds.chargeId,
      order_id: schema.serviceRefunds.orderId,
      state: schema.serviceRefunds.state,
      remote_id: schema.serviceRefunds.remoteId,
      reference: schema.serviceRefunds.reference,
      amount: schema.serviceRefunds.amount,
      next_attempt: schema.serviceRefunds.nextAttempt,
      attempts: schema.serviceRefunds.attempts,
    })
    .from(schema.serviceRefunds)
    .where(
      and(
        eq(schema.serviceRefunds.mode, mode),
        eq(schema.serviceRefunds.state, 'pending'),
        lte(schema.serviceRefunds.nextAttempt, now),
      ),
    )
    .orderBy(asc(schema.serviceRefunds.nextAttempt), asc(sql`rowid`))
    .limit(15)
    .all();
  for (const r of pending) {
    const claim = await database(env.DB)
      .update(schema.serviceRefunds)
      .set({
        nextAttempt: now + 60000,
        attempts: sql`${schema.serviceRefunds.attempts}+1`,
      })
      .where(
        and(
          eq(schema.serviceRefunds.mode, mode),
          eq(schema.serviceRefunds.chargeId, r.charge_id),
          eq(schema.serviceRefunds.state, 'pending'),
          lte(schema.serviceRefunds.nextAttempt, now),
        ),
      )
      .run();
    if (!claim.meta.changes) continue;
    try {
      const result = await bachs(env, '/refunds', {
        key: r.reference ?? undefined,
        data: {
          charge_id: r.charge_id,
          reference: r.reference,
          ...(r.amount ? { amount: r.amount } : {}),
        },
      });
      await database(env.DB)
        .update(schema.serviceRefunds)
        .set({ state: 'sent', remoteId: result.refund_id ?? result.id ?? null })
        .where(
          and(
            eq(schema.serviceRefunds.mode, mode),
            eq(schema.serviceRefunds.chargeId, r.charge_id),
            eq(schema.serviceRefunds.state, 'pending'),
          ),
        )
        .run();
    } catch {
      // Replay the same merchant reference after a network failure.
      await database(env.DB)
        .update(schema.serviceRefunds)
        .set({ nextAttempt: now + Math.min(60, 2 ** Math.min(6, r.attempts)) * 60000 })
        .where(
          and(
            eq(schema.serviceRefunds.mode, mode),
            eq(schema.serviceRefunds.chargeId, r.charge_id),
            eq(schema.serviceRefunds.state, 'pending'),
          ),
        )
        .run();
    }
  }
}
