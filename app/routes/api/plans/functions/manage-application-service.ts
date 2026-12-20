import {
  billingCustomer,
  createBillingCustomer,
} from '@/routes/api/billing/helpers/customers.ts';
import { chargeSavedCard } from '@/routes/api/plans/helpers/saved-card-payment.ts';
import { billingMode } from '@/routes/api/billing/helpers/access.ts';
import {
  BachsRequestError,
  provider as bachs,
  hostedUrl,
} from '@/routes/api/billing/helpers/client.ts';
import { minor } from '@/routes/api/billing/helpers/money.ts';
import { ownerPlan } from '@/routes/api/plans/helpers/applications.ts';
import {
  currentVisaSourcesS,
  pathwaysP,
  selectionFor,
} from '@/routes/api/plans/helpers/orders.ts';
import { servicePayload } from '@/routes/api/plans/helpers/payloads.ts';
import { Opaige } from '@/routes/api/providers/helpers/opaige.ts';
import {
  availableQuote,
  checkoutReady,
} from '@/routes/api/providers/helpers/pricing.ts';
import { HttpError, json } from '@/routes/api/shared/http.ts';
import { endpoint, identifier, payload } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import type { DocumentSummary } from '@shared/domain.ts';
import type { ReviewPage } from '@shared/provider-types.ts';
import { and, eq, gt, isNull, lte, sql } from 'drizzle-orm';
export const manageApplicationService = endpoint(
  { member: true },
  async ({ request, env, params, user, url }) => {
    const planId = identifier(params.planId);

    const plan = await ownerPlan(env, user, planId);
    const mode = billingMode(env);
    const now = Date.now();

    const v = await payload(request, servicePayload);
    if (v.action === 'cancel') {
      await database(env.DB)
        .update(schema.serviceOrders)
        .set({ state: 'stale', invalidated: now })
        .where(
          and(
            eq(schema.serviceOrders.id, v.id),
            eq(schema.serviceOrders.planId, planId),
            eq(schema.serviceOrders.userId, user.id),
            eq(schema.serviceOrders.mode, mode),
            sql`${schema.serviceOrders.state} IN ('quoted','checkout') AND coalesce(${schema.serviceOrders.paymentRoute}, '') != 'card'`,
          ),
        )
        .run();
      return json({ saved: true });
    }
    if (!checkoutReady(env, 'staff'))
      throw new HttpError(503, 'Paid services are awaiting checkout configuration.');
    if (v.action === 'quote') {
      if (typeof v.offer !== 'string') throw new HttpError(400, 'Choose a service.');
      const q = await availableQuote(env, planId, v.offer);
      if (
        q.service === 'filing' &&
        (await database(env.DB)
          .select({ '1': sql<number>`${1}`.as('1') })
          .from(schema.serviceOrders)
          .where(
            and(
              eq(schema.serviceOrders.mode, mode),
              eq(schema.serviceOrders.planId, planId),
              eq(schema.serviceOrders.service, 'filing'),
              eq(schema.serviceOrders.state, 'complete'),
            ),
          )
          .get())
      )
        throw new HttpError(409, 'This application already has a completed filing.');
      if (
        !checkoutReady(env, q.service) ||
        (q.service !== 'staff' && !env.OPAIGE_API_KEY)
      )
        throw new HttpError(503, 'The provider is awaiting configuration.');
      if (
        q.service === 'staff' &&
        (await database(env.DB)
          .select({ id: schema.documentReviews.id })
          .from(schema.documentReviews)
          .where(
            and(
              eq(schema.documentReviews.planId, planId),
              sql`${schema.documentReviews.state} IN ('queued','legacy_payment')`,
            ),
          )
          .get())
      )
        throw new HttpError(409, 'A staff review is already in progress.');
      if (minor(q.total, q.currency) <= 0)
        throw new HttpError(409, 'A payable price is required.');
      const selection =
        q.service === 'difference'
          ? {
              parent: v.offer.slice(11),
              files: [] as DocumentSummary[],
              pages: [] as ReviewPage[],
            }
          : await selectionFor(env, user, plan, q.service, v);
      const id = crypto.randomUUID();
      if (q.service === 'filing') await new Opaige(env).wallet(q.route, q);
      const expiry =
        v.offer === 'staff'
          ? null
          : await database(env.DB)
              .select({ expires: schema.visaOffers.expires })
              .from(schema.visaOffers)
              .where(eq(schema.visaOffers.id, v.offer))
              .get();
      const onlySource =
        q.service === 'staff'
          ? null
          : await database(env.DB)
              .select({
                deadline: sql<string>`max(${currentVisaSourcesS.expires})`.as(
                  'deadline',
                ),
              })
              .from(pathwaysP)
              .innerJoin(
                currentVisaSourcesS,
                eq(currentVisaSourcesS.pathwayId, pathwaysP.id),
              )
              .where(
                and(
                  eq(pathwaysP.id, plan.pathwayId),
                  eq(pathwaysP.imported, 1),
                  eq(currentVisaSourcesS.enabled, 1),
                ),
              )
              .get();
      const deadline = Math.min(
        now + 30 * 60000,
        expiry ? Date.parse(expiry.expires) : Infinity,
        onlySource?.deadline ? Date.parse(onlySource.deadline) : Infinity,
      );
      const results = await database(env.DB).batch([
        database(env.DB)
          .update(schema.serviceOrders)
          .set({ state: 'expired' })
          .where(
            and(
              eq(schema.serviceOrders.planId, planId),
              lte(schema.serviceOrders.expires, now),
              sql`${schema.serviceOrders.state} IN ('quoted','checkout') AND coalesce(${schema.serviceOrders.paymentRoute}, '') != 'card'`,
            ),
          ),
        database(env.DB)
          .insert(schema.serviceOrders)
          .values({
            id: id,
            planId: planId,
            userId: user.id,
            mode: mode,
            service: q.service,
            offerId: v.offer,
            quote: JSON.stringify(q),
            selection: JSON.stringify(selection),
            expires: deadline,
            created: now,
          })
          .onConflictDoNothing(),
      ]);
      if (!results[1].meta.changes)
        throw new HttpError(
          409,
          'An order for this service is already open. Check it in this application.',
        );
      return json({ id }, 201);
    }
    if (v.action !== 'pay' || v.accepted !== true)
      throw new HttpError(400, 'Accept the displayed price before continuing.');
    const order = await database(env.DB)
      .select({
        id: schema.serviceOrders.id,
        service: schema.serviceOrders.service,
        offerId: schema.serviceOrders.offerId,
        quote: schema.serviceOrders.quote,
        expires: schema.serviceOrders.expires,
        state: schema.serviceOrders.state,
        paymentRoute: schema.serviceOrders.paymentRoute,
        checkoutUrl: schema.serviceOrders.checkoutUrl,
      })
      .from(schema.serviceOrders)
      .where(
        and(
          eq(schema.serviceOrders.id, v.id),
          eq(schema.serviceOrders.userId, user.id),
          eq(schema.serviceOrders.planId, planId),
          eq(schema.serviceOrders.mode, mode),
        ),
      )
      .get();
    if (order?.paymentRoute === 'card' && order.state === 'checkout') {
      if (v.payment !== 'card')
        throw new HttpError(409, 'A saved-card payment is already in progress.');
      const customer = await billingCustomer(env, user);
      if (!customer) throw new HttpError(409, 'Check your payment details in Account.');
      await chargeSavedCard(env, order.id, customer, JSON.parse(order.quote), {
        retry: true,
        expired: order.expires <= now,
      });
      return json({ pending: true });
    }
    if (!order || !['quoted', 'checkout'].includes(order.state) || order.expires <= now)
      throw new HttpError(
        409,
        'This quote has changed or expired. Request a fresh price.',
      );
    if (!checkoutReady(env, order.service))
      throw new HttpError(503, 'Filing checkout is unavailable.');
    if (order.service === 'staff' && order.state === 'checkout' && order.checkoutUrl)
      return json({ url: order.checkoutUrl });
    const q = await availableQuote(env, planId, order.offerId);
    if (JSON.stringify(q) !== order.quote) {
      await database(env.DB)
        .update(schema.serviceOrders)
        .set({ state: 'stale', invalidated: now })
        .where(
          and(
            eq(schema.serviceOrders.id, order.id),
            sql`${schema.serviceOrders.state} IN ('quoted','checkout') AND coalesce(${schema.serviceOrders.paymentRoute}, '') != 'card'`,
          ),
        )
        .run();
      throw new HttpError(
        409,
        'The price has changed. Request a fresh quote to see the new total.',
      );
    }
    if (q.service === 'filing') await new Opaige(env).wallet(q.route, q);
    if (order.checkoutUrl) return json({ url: order.checkoutUrl });
    const route = order.paymentRoute || v.payment;
    if (route !== v.payment && (v.payment === 'card' || route === 'hosted-save'))
      throw new HttpError(
        409,
        'Continue with the payment method already chosen for this quote.',
      );
    const save = route === 'hosted-save';
    if (save && !['USD', 'NGN'].includes(q.currency))
      throw new HttpError(400, 'Use standard checkout for this currency.');
    let customer = await billingCustomer(env, user);
    if (save && !customer) customer = await createBillingCustomer(env, user);
    if (route === 'card' && !customer)
      throw new HttpError(409, 'Pay through checkout to save a card first.');
    const claim = await database(env.DB)
      .update(schema.serviceOrders)
      .set({
        paymentRoute: route,
        ...(route === 'card' && {
          state: 'checkout',
          reason: 'Awaiting Bachs payment confirmation.',
        }),
      })
      .where(
        and(
          eq(schema.serviceOrders.id, order.id),
          eq(schema.serviceOrders.state, order.state),
          gt(schema.serviceOrders.expires, Date.now()),
          order.paymentRoute
            ? eq(schema.serviceOrders.paymentRoute, order.paymentRoute)
            : isNull(schema.serviceOrders.paymentRoute),
        ),
      )
      .run();
    if (!claim.meta.changes)
      throw new HttpError(409, 'A payment is already in progress. Refresh this quote.');
    if (route === 'card' && customer) {
      await chargeSavedCard(env, order.id, customer, q);
      return json({ pending: true });
    }
    const origin = env.APP_ORIGIN || url.origin;
    const back = origin + '/plan/' + planId;
    const remote = await bachs(env, '/checkout-sessions', {
      key: (save ? 'vc-service-save-' : 'vc-service-') + order.id,
      data: {
        pricing: { amount: q.total, currency: q.currency },
        billing_currency: q.currency,
        customer: customer
          ? { customer_id: customer }
          : { email: user.email, name: user.name },
        ...(save && { save_payment_method: true }),
        metadata: { vc_service_order: order.id },
        reference: order.id,
        success_url: back,
        cancel_url: back,
        expires_in_minutes: Math.max(1, Math.floor((order.expires - now) / 60000)),
      },
    }).catch(async (error: unknown) => {
      if (
        !(error instanceof BachsRequestError) ||
        error.code !== 'CHECKOUT_CANNOT_SAVE_PAYMENT_METHOD'
      )
        throw error;
      await database(env.DB)
        .update(schema.serviceOrders)
        .set({ paymentRoute: 'hosted' })
        .where(
          and(
            eq(schema.serviceOrders.id, order.id),
            eq(schema.serviceOrders.paymentRoute, 'hosted-save'),
          ),
        )
        .run();
      throw new HttpError(
        409,
        'Bachs could not save a card for this payment. Clear the save card option and continue to checkout.',
      );
    });
    const href = hostedUrl(remote.checkout_url);
    if (!remote.checkout_id)
      throw new HttpError(502, 'Payment checkout could not be identified.');
    const saved = await database(env.DB)
      .update(schema.serviceOrders)
      .set({ checkoutId: remote.checkout_id, checkoutUrl: href, state: 'checkout' })
      .where(
        and(
          eq(schema.serviceOrders.id, order.id),
          sql`${schema.serviceOrders.state} IN ('quoted','checkout')`,
          gt(schema.serviceOrders.expires, Date.now()),
        ),
      )
      .run();
    if (!saved.meta.changes)
      throw new HttpError(
        409,
        'The quote has changed. Review the new price before paying.',
      );
    return json({ url: href });
  },
);
