import { billingMode } from '@/routes/api/billing/helpers/access.ts';
import { decimal, minor } from '@/routes/api/billing/helpers/money.ts';
import { Opaige, reviewResult } from '@/routes/api/providers/helpers/opaige.ts';
import { HttpError, json, readBytes } from '@/routes/api/shared/http.ts';
import { atomicBatch } from '@db/batch.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import type { ServiceOrder, ServiceQuote, ServiceSelection } from '@shared/domain.ts';
import { requireValue } from '@shared/http-error.ts';
import type { OpaigeResponse } from '@shared/provider-types.ts';
import type { Env } from '@workers/env.ts';
import { and, asc, eq, exists, lt, lte, notExists, or, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';

export const safeLink = (value: unknown) => {
  try {
    const url = new URL(String(value));
    return url.protocol === 'https:' && !url.username && !url.password
      ? url.href
      : null;
  } catch {
    return null;
  }
};

export async function update(
  env: Env,
  id: string,
  state: string,
  reason: string | null = null,
  link: unknown = null,
  result: unknown = null,
) {
  await database(env.DB)
    .update(schema.serviceOrders)
    .set({
      state: state,
      reason: reason,
      actionUrl: safeLink(link),
      result: sql`coalesce(${result ? JSON.stringify(result) : null},${schema.serviceOrders.result})`,
      nextCheck: Date.now() + 300000,
      leaseUntil: 0,
    })
    .where(eq(schema.serviceOrders.id, id))
    .run();
}

export async function reconcileFee(
  env: Env,
  o: ServiceOrder,
  submission: OpaigeResponse,
  q: ServiceQuote,
) {
  const fee = submission.fee;
  if (fee?.state)
    await database(env.DB)
      .update(schema.filingReservations)
      .set({ walletState: String(fee.state) })
      .where(eq(schema.filingReservations.orderId, o.id))
      .run();
  if (!submission.paid || fee?.state !== 'settled') {
    await update(
      env,
      o.id,
      submission.paid ? 'reconciling' : 'fee_due',
      'Your application has a reference. We are checking the government payment.',
      null,
      { reference: submission.trn, next: submission.next_step },
    );
    return;
  }
  const amount = fee.government_amount ?? fee.government_fee?.amount;
  const currency = fee.government_currency ?? fee.government_fee?.currency;
  if (amount == null || currency !== q.currency) {
    await update(
      env,
      o.id,
      'reconciling',
      'We are confirming the final government charge.',
      null,
      {
        reference: submission.trn,
        next: submission.next_step,
      },
    );
    return;
  }
  const delta = minor(q.government, q.currency) - minor(amount, currency);
  await database(env.DB)
    .update(schema.filingReservations)
    .set({ settled: String(amount), state: 'settled' })
    .where(eq(schema.filingReservations.orderId, o.id))
    .run();
  if (delta < 0) {
    await database(env.DB)
      .update(schema.serviceOrders)
      .set({ adjustment: decimal(-delta, currency) })
      .where(eq(schema.serviceOrders.id, o.id))
      .run();
    await update(
      env,
      o.id,
      'extra_fee',
      'The authority charged a higher government fee. Review the difference before paying.',
      null,
      { reference: submission.trn, next: submission.next_step },
    );
    return;
  }
  if (delta > 0) {
    const charges = [o, ...(await adjustments(env, o))];
    let excess = delta;
    const refunds: BatchItem<'sqlite'>[] = [];
    for (const charge of charges) {
      const part = Math.min(
        excess,
        minor(JSON.parse(charge.quote).government, currency),
      );
      if (part > 0)
        refunds.push(
          database(env.DB)
            .insert(schema.serviceRefunds)
            .values({
              mode: o.mode,
              chargeId: requireValue(charge.charge_id, 'Missing settled charge.'),
              orderId: o.id,
              reference: 'vc-excess-' + charge.id,
              amount: decimal(part, currency),
            })
            .onConflictDoNothing(),
        );
      excess -= part;
    }
    if (excess || !refunds.length)
      throw new Error('Government charge allocation needs reconciliation');
    await atomicBatch(database(env.DB), refunds);
  }
  await update(
    env,
    o.id,
    'complete',
    delta > 0 ? 'The excess government fee is being returned.' : null,
    null,
    {
      reference: submission.trn,
      next: submission.next_step,
    },
  );
}

export function adjustments(env: Env, o: ServiceOrder) {
  return database(env.DB)
    .select({
      id: schema.serviceOrders.id,
      charge_id: schema.serviceOrders.chargeId,
      quote: schema.serviceOrders.quote,
    })
    .from(schema.serviceOrders)
    .where(
      and(
        eq(schema.serviceOrders.mode, o.mode),
        eq(schema.serviceOrders.planId, o.plan_id),
        eq(schema.serviceOrders.service, 'difference'),
        eq(schema.serviceOrders.state, 'complete'),
        sql`json_extract(${schema.serviceOrders.selection},'$.parent')=${o.id}`,
      ),
    )
    .orderBy(asc(schema.serviceOrders.created))
    .all();
}

export async function processOne(env: Env, o: ServiceOrder) {
  const selected = JSON.parse(o.selection) as ServiceSelection;
  const q = JSON.parse(o.quote) as ServiceQuote;
  const api = new Opaige(env);
  if (o.service === 'difference') {
    await database(env.DB).batch([
      database(env.DB)
        .update(schema.serviceOrders)
        .set({
          state: sql`CASE WHEN ${schema.serviceOrders.submittedAt} IS NULL THEN 'applicant' ELSE 'reconciling' END`,
          reason: 'Government fee difference received.',
          adjustment: null,
          nextCheck: 0,
        })
        .where(
          and(
            eq(
              schema.serviceOrders.id,
              requireValue(selected.parent, 'Missing parent service order.'),
            ),
            eq(schema.serviceOrders.planId, o.plan_id),
            eq(schema.serviceOrders.state, 'extra_fee'),
            eq(schema.serviceOrders.adjustment, q.total),
          ),
        ),
      database(env.DB)
        .update(schema.serviceOrders)
        .set({ state: 'complete', leaseUntil: 0 })
        .where(eq(schema.serviceOrders.id, o.id)),
    ]);
    return;
  }
  if (o.service === 'staff') {
    await database(env.DB).batch([
      database(env.DB)
        .insert(schema.documentReviews)
        .values({
          id: o.id,
          planId: o.plan_id,
          userId: o.user_id,
          files: JSON.stringify(selected.files),
          free: 0,
          fee: q.total,
          currency: q.currency,
          state: 'queued',
        })
        .onConflictDoNothing(),
      database(env.DB)
        .update(schema.serviceOrders)
        .set({
          state: sql`CASE WHEN ${exists(database(env.DB).select({ id: schema.documentReviews.id }).from(schema.documentReviews).where(eq(schema.documentReviews.id, o.id)))} THEN 'staff_queue' ELSE 'attention' END`,
          leaseUntil: 0,
        })
        .where(eq(schema.serviceOrders.id, o.id)),
    ]);
    return;
  }
  if (o.service === 'review') {
    const data = o.remote_id
      ? await api.request('/file-review/' + encodeURIComponent(o.remote_id))
      : await api.review(o, selected);
    if (data.id && ['queued', 'processing', 'pending'].includes(data.status ?? '')) {
      await database(env.DB)
        .update(schema.serviceOrders)
        .set({
          remoteId: data.id,
          state: 'paid',
          leaseUntil: 0,
          nextCheck: Date.now() + 300000,
        })
        .where(eq(schema.serviceOrders.id, o.id))
        .run();
      return;
    }
    const report = reviewResult(
      data,
      requireValue(selected.pages, 'Missing review pages.'),
    );
    await database(env.DB)
      .update(schema.serviceOrders)
      .set({
        state: 'complete',
        remoteId: data.id,
        result: JSON.stringify(report),
        leaseUntil: 0,
      })
      .where(eq(schema.serviceOrders.id, o.id))
      .run();
    await env.DOCUMENTS.delete('review-orders/' + o.id);
    return;
  }
  const extras = await adjustments(env, o);
  if (extras.length)
    q.government = decimal(
      extras.reduce(
        (sum, row) => sum + minor(JSON.parse(row.quote).government, q.currency),
        minor(q.government, q.currency),
      ),
      q.currency,
    );
  if (!o.remote_id) {
    const started = await database(env.DB)
      .update(schema.serviceOrders)
      .set({ intakeStarted: Date.now() })
      .where(
        and(
          eq(schema.serviceOrders.id, o.id),
          sql`${schema.serviceOrders.intakeStarted} IS NULL`,
        ),
      )
      .run();
    if (!started.meta.changes) {
      await update(
        env,
        o.id,
        'attention',
        'The team is locating your existing intake with Opaige.',
      );
      return;
    }
    const intake = await api.intake(o, selected, q);
    if (!intake.id || !safeLink(intake.intake_url))
      throw new Error('Incomplete intake response');
    await database(env.DB)
      .update(schema.serviceOrders)
      .set({
        remoteId: intake.id,
        state: 'applicant',
        actionUrl: safeLink(intake.intake_url),
        nextCheck: Date.now() + 300000,
        leaseUntil: 0,
      })
      .where(eq(schema.serviceOrders.id, o.id))
      .run();
    return;
  }
  const intake = await api.request(
    '/submissions/intakes/' + encodeURIComponent(o.remote_id),
  );
  const id = intake.submission?.id;
  if (!id) {
    await update(
      env,
      o.id,
      intake.status === 'needs_attention' ? 'attention' : 'applicant',
      null,
      intake.intake_url || o.action_url,
    );
    return;
  }
  const path = '/submissions/' + encodeURIComponent(id);
  const submission = await api.request(path);
  if (submission.submitted === true || submission.status === 'submitted') {
    await reconcileFee(env, o, submission, q);
    return;
  }
  if (o.submitted_at) {
    await update(
      env,
      o.id,
      'reconciling',
      'We are confirming the existing filing reference with Opaige.',
      null,
      {
        reference: submission.trn,
      },
    );
    return;
  }
  if (
    intake.status === 'needs_attention' ||
    ['failed', 'needs_attention'].includes(submission.status ?? '')
  ) {
    await update(
      env,
      o.id,
      'attention',
      'The team is checking the filing with Opaige.',
    );
    return;
  }
  if (
    !['parked', 'awaiting_signature', 'ready', 'awaiting_declaration'].includes(
      submission.status ?? '',
    )
  ) {
    await update(
      env,
      o.id,
      'applicant',
      null,
      submission.sign_url || intake.intake_url || o.action_url,
      {
        next: submission.next_step,
      },
    );
    return;
  }
  const account = await api.request(path + '/account');
  if (!account.declaration_accepted_at) {
    await update(
      env,
      o.id,
      'applicant',
      'Review and sign the declaration to continue.',
      account.sign_url || submission.sign_url,
      { next: submission.next_step },
    );
    return;
  }
  let funds;
  try {
    funds = await api.wallet(q.route, q, true);
  } catch (e) {
    if (e.details?.feeDifference > 0) {
      await database(env.DB)
        .update(schema.serviceOrders)
        .set({
          state: 'extra_fee',
          adjustment: decimal(e.details.feeDifference, q.currency),
          reason: 'Review the change in the official fee before filing.',
          leaseUntil: 0,
          actionUrl: null,
        })
        .where(eq(schema.serviceOrders.id, o.id))
        .run();
      return;
    }
    await update(
      env,
      o.id,
      'awaiting_funds',
      'We are checking government fee availability. Your payment is recorded.',
    );
    return;
  }
  const claim = await database(env.DB).batch([
    database(env.DB)
      .insert(schema.filingReservations)
      .values({
        orderId: o.id,
        currency: q.currency,
        reserved: funds.government,
        walletHold: funds.hold,
        walletCurrency: funds.currency,
      })
      .onConflictDoNothing(),
    database(env.DB)
      .update(schema.serviceOrders)
      .set({ submittedAt: Date.now(), state: 'reconciling' })
      .where(
        and(
          eq(schema.serviceOrders.id, o.id),
          sql`${schema.serviceOrders.submittedAt} IS NULL`,
        ),
      ),
  ]);
  if (!claim[1].meta.changes) return;
  try {
    const submitted = await api.request(
      path + '/submit',
      { authorize: true, fee_payment: 'balance' },
      o.id + '-submit',
    );
    if (submitted.submitted || submitted.status === 'submitted')
      await reconcileFee(env, o, submitted, q);
    else
      await update(
        env,
        o.id,
        'reconciling',
        'The filing was sent. We are waiting for its government reference.',
      );
  } catch (e) {
    if (e instanceof HttpError && e.status === 402) {
      await database(env.DB)
        .update(schema.serviceOrders)
        .set({
          submittedAt: null,
          state: 'awaiting_funds',
          leaseUntil: 0,
          nextCheck: Date.now() + 300000,
        })
        .where(eq(schema.serviceOrders.id, o.id))
        .run();
    } else
      await update(
        env,
        o.id,
        'reconciling',
        'We are checking whether the authority received the filing.',
      );
  }
}

export async function serviceWork(env: Env) {
  const mode = billingMode(env);
  const now = Date.now();
  await database(env.DB)
    .update(schema.serviceOrders)
    .set({ state: 'expired' })
    .where(
      and(
        sql`${schema.serviceOrders.state} IN ('quoted','checkout')`,
        lte(schema.serviceOrders.expires, now),
      ),
    )
    .run();
  const active = await database(env.DB)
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
        eq(schema.serviceOrders.mode, mode),
        sql`${schema.serviceOrders.state} IN ('paid','applicant','reconciling','fee_due','awaiting_funds')`,
        lt(schema.serviceOrders.leaseUntil, now),
        lte(schema.serviceOrders.nextCheck, now),
      ),
    )
    .orderBy(asc(schema.serviceOrders.nextCheck), asc(schema.serviceOrders.created))
    .limit(8)
    .all();
  for (const o of active) {
    const claim = await database(env.DB)
      .update(schema.serviceOrders)
      .set({ leaseUntil: Date.now() + 120000 })
      .where(
        and(
          eq(schema.serviceOrders.id, o.id),
          eq(schema.serviceOrders.state, o.state),
          lt(schema.serviceOrders.leaseUntil, now),
        ),
      )
      .run();
    if (!claim.meta.changes) continue;
    try {
      await processOne(env, o);
    } catch {
      await database(env.DB)
        .update(schema.serviceOrders)
        .set({
          attempts: sql`${schema.serviceOrders.attempts}+1`,
          leaseUntil: 0,
          nextCheck: Date.now() + 300000,
          state: sql`CASE WHEN ${schema.serviceOrders.attempts}>=4 THEN 'attention' ELSE ${schema.serviceOrders.state} END`,
          reason: 'We are checking the provider response. Your payment is recorded.',
        })
        .where(eq(schema.serviceOrders.id, o.id))
        .run();
    }
  }
  // Keep the quote PDF until late, valid payments have had time to settle.
  const stale = await database(env.DB)
    .select({ id: schema.serviceOrders.id })
    .from(schema.serviceOrders)
    .where(
      and(
        eq(schema.serviceOrders.service, 'review'),
        sql`${schema.serviceOrders.state} IN ('expired','stale','refunded','complete')`,
        lt(schema.serviceOrders.created, now - 7 * 86400000),
        eq(schema.serviceOrders.pdfRemoved, 0),
      ),
    )
    .limit(50)
    .all();
  for (const o of stale) {
    await env.DOCUMENTS.delete('review-orders/' + o.id);
    await database(env.DB)
      .update(schema.serviceOrders)
      .set({ pdfRemoved: 1 })
      .where(eq(schema.serviceOrders.id, o.id))
      .run();
  }
}

export async function opaigeWebhook(request: Request, env: Env) {
  if (!env.OPAIGE_WEBHOOK_SECRET)
    throw new HttpError(503, 'Provider callbacks are awaiting configuration.');
  const raw = await readBytes(request, 200000);
  const parts = Object.fromEntries(
    (request.headers.get('Opaige-Signature') || '')
      .split(',')
      .map((p) => p.trim().split('=')),
  );
  if (
    !/^\d+$/.test(parts.t) ||
    Math.abs(Date.now() / 1000 - Number(parts.t)) > 300 ||
    !/^[\da-f]{64}$/i.test(parts.v1)
  )
    throw new HttpError(401, 'Invalid callback signature.');
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(env.OPAIGE_WEBHOOK_SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify'],
  );
  const prefix = new TextEncoder().encode(parts.t + '.');
  const message = new Uint8Array(prefix.length + raw.length);
  message.set(prefix);
  message.set(raw, prefix.length);
  if (
    !(await crypto.subtle.verify(
      'HMAC',
      key,
      Uint8Array.from(parts.v1.match(/../g), (s) => parseInt(String(s), 16)),
      message,
    ))
  )
    throw new HttpError(401, 'Invalid callback signature.');
  const event = JSON.parse(new TextDecoder().decode(raw));
  if (typeof event.id !== 'string' || !event.id)
    throw new HttpError(400, 'Missing provider event ID.');
  await database(env.DB).batch([
    database(env.DB)
      .update(schema.serviceOrders)
      .set({ nextCheck: 0 })
      .where(
        and(
          eq(schema.serviceOrders.mode, billingMode(env)),
          eq(schema.serviceOrders.service, 'filing'),
          or(
            eq(schema.serviceOrders.id, event.data?.ref ?? ''),
            eq(schema.serviceOrders.remoteId, event.data?.intake_id ?? ''),
          ),
          notExists(
            database(env.DB)
              .select({ id: schema.filingEvents.id })
              .from(schema.filingEvents)
              .where(eq(schema.filingEvents.id, event.id)),
          ),
        ),
      ),
    database(env.DB)
      .insert(schema.filingEvents)
      .values({ id: event.id })
      .onConflictDoNothing(),
  ]);
  return json({ received: true });
}
