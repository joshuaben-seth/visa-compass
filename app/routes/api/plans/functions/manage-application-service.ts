import { billingMode } from '@/routes/api/billing/helpers/access.ts';
import { provider as bachs, hostedUrl } from '@/routes/api/billing/helpers/client.ts';
import { minor } from '@/routes/api/billing/helpers/money.ts';
import { ownerPlan } from '@/routes/api/plans/helpers/applications.ts';
import {
  currentVisaSourcesS,
  pathwaysP,
  selectionFor,
} from '@/routes/api/plans/helpers/orders.ts';
import { servicePayload } from '@/routes/api/plans/helpers/payloads.ts';
import { Opaige, reviewPDF } from '@/routes/api/providers/helpers/opaige.ts';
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
import { and, eq, gt, lte, sql } from 'drizzle-orm';
export const manageApplicationService = endpoint(
  { member: true },
  async ({ request, env, params, user }) => {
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
            sql`${schema.serviceOrders.state} IN ('quoted','checkout')`,
          ),
        )
        .run();
      return json({ saved: true });
    }
    if (!checkoutReady(env))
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
      if (q.service !== 'staff' && !env.OPAIGE_API_KEY)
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
      if (q.service === 'review') {
        const pdf = await reviewPDF(env, user.id, selection.files);
        selection.pages = pdf.pages;
        await env.DOCUMENTS.put('review-orders/' + id, pdf.data);
      }
      try {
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
                sql`${schema.serviceOrders.state} IN ('quoted','checkout')`,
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
      } catch (e) {
        if (q.service === 'review') await env.DOCUMENTS.delete('review-orders/' + id);
        throw e;
      }
      return json({ id }, 201);
    }
    if (v.action !== 'pay' || v.accepted !== true)
      throw new HttpError(400, 'Accept the displayed price before continuing.');
    const order = await database(env.DB)
      .select({
        id: schema.serviceOrders.id,
        plan_id: schema.serviceOrders.planId,
        user_id: schema.serviceOrders.userId,
        mode: schema.serviceOrders.mode,
        service: schema.serviceOrders.service,
        offer_id: schema.serviceOrders.offerId,
        quote: schema.serviceOrders.quote,
        selection: schema.serviceOrders.selection,
        expires: schema.serviceOrders.expires,
        created: schema.serviceOrders.created,
        state: schema.serviceOrders.state,
        checkout_id: schema.serviceOrders.checkoutId,
        checkout_url: schema.serviceOrders.checkoutUrl,
        charge_id: schema.serviceOrders.chargeId,
        remote_id: schema.serviceOrders.remoteId,
        action_url: schema.serviceOrders.actionUrl,
        result: schema.serviceOrders.result,
        lease_until: schema.serviceOrders.leaseUntil,
        next_check: schema.serviceOrders.nextCheck,
        reason: schema.serviceOrders.reason,
        invalidated: schema.serviceOrders.invalidated,
        intake_started: schema.serviceOrders.intakeStarted,
        adjustment: schema.serviceOrders.adjustment,
        submitted_at: schema.serviceOrders.submittedAt,
        attempts: schema.serviceOrders.attempts,
        pdf_removed: schema.serviceOrders.pdfRemoved,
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
    if (!order || !['quoted', 'checkout'].includes(order.state) || order.expires <= now)
      throw new HttpError(
        409,
        'This quote has changed or expired. Request a fresh price.',
      );
    const q = await availableQuote(env, planId, order.offer_id);
    if (JSON.stringify(q) !== order.quote) {
      await database(env.DB)
        .update(schema.serviceOrders)
        .set({ state: 'stale', invalidated: now })
        .where(
          and(
            eq(schema.serviceOrders.id, order.id),
            sql`${schema.serviceOrders.state} IN ('quoted','checkout')`,
          ),
        )
        .run();
      throw new HttpError(
        409,
        'The price has changed. Request a fresh quote to see the new total.',
      );
    }
    if (q.service === 'filing') await new Opaige(env).wallet(q.route, q);
    if (order.checkout_url) return json({ url: order.checkout_url });
    const origin = env.APP_ORIGIN || new URL(request.url).origin;
    const back = origin + '/plan/' + planId;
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
