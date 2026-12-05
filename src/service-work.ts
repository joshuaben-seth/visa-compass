import { billingMode } from './access.ts';
import { first, HttpError, json, readBytes, rows, write } from './http.ts';
import { Opaige, reviewResult } from './opaige.ts';
import { minor, decimal } from './service-money.ts';
const safeLink = (value) => {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
};
async function update(env, id, state, reason = null, link = null, result = null) {
  await write(
    env.DB,
    'UPDATE service_orders SET state=?,reason=?,action_url=?,result=coalesce(?,result),next_check=?,lease_until=0 WHERE id=?',
    state,
    reason,
    safeLink(link),
    result ? JSON.stringify(result) : null,
    Date.now() + 300000,
    id,
  );
}
async function reconcileFee(env, o, submission, q) {
  const fee = submission.fee;
  if (fee?.state)
    await write(env.DB, 'UPDATE filing_reservations SET wallet_state=? WHERE order_id=?', String(fee.state), o.id);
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
  const amount = fee.government_amount ?? fee.government_fee?.amount,
    currency = fee.government_currency ?? fee.government_fee?.currency;
  if (amount == null || currency !== q.currency) {
    await update(env, o.id, 'reconciling', 'We are confirming the final government charge.', null, {
      reference: submission.trn,
      next: submission.next_step,
    });
    return;
  }
  const delta = minor(q.government, q.currency) - minor(amount, currency);
  await write(
    env.DB,
    "UPDATE filing_reservations SET settled=?,state='settled' WHERE order_id=?",
    String(amount),
    o.id,
  );
  if (delta < 0) {
    await write(env.DB, 'UPDATE service_orders SET adjustment=? WHERE id=?', decimal(-delta, currency), o.id);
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
    const refunds = [];
    for (const charge of charges) {
      const part = Math.min(excess, minor(JSON.parse(charge.quote).government, currency));
      if (part > 0)
        refunds.push(
          env.DB.prepare(
            'INSERT OR IGNORE INTO service_refunds(mode,charge_id,order_id,reference,amount) VALUES(?,?,?,?,?)',
          ).bind(o.mode, charge.charge_id, o.id, 'vc-excess-' + charge.id, decimal(part, currency)),
        );
      excess -= part;
    }
    if (excess || !refunds.length) throw new Error('Government charge allocation needs reconciliation');
    await env.DB.batch(refunds);
  }
  await update(env, o.id, 'complete', delta > 0 ? 'The excess government fee is being returned.' : null, null, {
    reference: submission.trn,
    next: submission.next_step,
  });
}
function adjustments(env, o) {
  return rows(
    env.DB,
    "SELECT id,charge_id,quote FROM service_orders WHERE mode=? AND plan_id=? AND service='difference' AND state='complete' AND json_extract(selection,'$.parent')=? ORDER BY created",
    o.mode,
    o.plan_id,
    o.id,
  );
}
async function processOne(env, o) {
  const selected = JSON.parse(o.selection),
    q = JSON.parse(o.quote),
    api = new Opaige(env);
  if (o.service === 'difference') {
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE service_orders SET state=CASE WHEN submitted_at IS NULL THEN 'applicant' ELSE 'reconciling' END,reason='Government fee difference received.',adjustment=NULL,next_check=0 WHERE id=? AND plan_id=? AND state='extra_fee' AND adjustment=?",
      ).bind(selected.parent, o.plan_id, q.total),
      env.DB.prepare("UPDATE service_orders SET state='complete',lease_until=0 WHERE id=?").bind(o.id),
    ]);
    return;
  }
  if (o.service === 'staff') {
    await env.DB.batch([
      env.DB.prepare(
        "INSERT OR IGNORE INTO document_reviews(id,plan_id,user_id,files,free,fee,currency,state) VALUES(?,?,?,?,0,?,?,'queued')",
      ).bind(o.id, o.plan_id, o.user_id, JSON.stringify(selected.files), q.total, q.currency),
      env.DB.prepare(
        "UPDATE service_orders SET state=CASE WHEN EXISTS(SELECT 1 FROM document_reviews WHERE id=?) THEN 'staff_queue' ELSE 'attention' END,lease_until=0 WHERE id=?",
      ).bind(o.id, o.id),
    ]);
    return;
  }
  if (o.service === 'review') {
    const data = o.remote_id
      ? await api.request('/file-review/' + encodeURIComponent(o.remote_id))
      : await api.review(o, selected);
    if (data.id && ['queued', 'processing', 'pending'].includes(data.status)) {
      await write(
        env.DB,
        "UPDATE service_orders SET remote_id=?,state='paid',lease_until=0,next_check=? WHERE id=?",
        data.id,
        Date.now() + 300000,
        o.id,
      );
      return;
    }
    const report = reviewResult(data, selected.pages);
    await write(
      env.DB,
      "UPDATE service_orders SET state='complete',remote_id=?,result=?,lease_until=0 WHERE id=?",
      data.id,
      JSON.stringify(report),
      o.id,
    );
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
    const started = await write(
      env.DB,
      'UPDATE service_orders SET intake_started=? WHERE id=? AND intake_started IS NULL',
      Date.now(),
      o.id,
    );
    if (!started.meta.changes) {
      await update(env, o.id, 'attention', 'The team is locating your existing intake with Opaige.');
      return;
    }
    const intake = await api.intake(o, selected, q);
    if (!intake.id || !safeLink(intake.intake_url)) throw new Error('Incomplete intake response');
    await write(
      env.DB,
      "UPDATE service_orders SET remote_id=?,state='applicant',action_url=?,next_check=?,lease_until=0 WHERE id=?",
      intake.id,
      safeLink(intake.intake_url),
      Date.now() + 300000,
      o.id,
    );
    return;
  }
  const intake = await api.request('/submissions/intakes/' + encodeURIComponent(o.remote_id)),
    id = intake.submission?.id;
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
    await update(env, o.id, 'reconciling', 'We are confirming the existing filing reference with Opaige.', null, {
      reference: submission.trn,
    });
    return;
  }
  if (intake.status === 'needs_attention' || ['failed', 'needs_attention'].includes(submission.status)) {
    await update(env, o.id, 'attention', 'The team is checking the filing with Opaige.');
    return;
  }
  if (!['parked', 'awaiting_signature', 'ready', 'awaiting_declaration'].includes(submission.status)) {
    await update(env, o.id, 'applicant', null, submission.sign_url || intake.intake_url || o.action_url, {
      next: submission.next_step,
    });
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
      await write(
        env.DB,
        "UPDATE service_orders SET state='extra_fee',adjustment=?,reason='Review the change in the official fee before filing.',lease_until=0,action_url=NULL WHERE id=?",
        decimal(e.details.feeDifference, q.currency),
        o.id,
      );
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
  const claim = await env.DB.batch([
    env.DB.prepare(
      'INSERT OR IGNORE INTO filing_reservations(order_id,currency,reserved,wallet_hold,wallet_currency) VALUES(?,?,?,?,?)',
    ).bind(o.id, q.currency, funds.government, funds.hold, funds.currency),
    env.DB.prepare(
      "UPDATE service_orders SET submitted_at=?,state='reconciling' WHERE id=? AND submitted_at IS NULL",
    ).bind(Date.now(), o.id),
  ]);
  if (!claim[1].meta.changes) return;
  try {
    const submitted = await api.request(
      path + '/submit',
      { authorize: true, fee_payment: 'balance' },
      o.id + '-submit',
    );
    if (submitted.submitted || submitted.status === 'submitted') await reconcileFee(env, o, submitted, q);
    else
      await update(env, o.id, 'reconciling', 'The filing was sent. We are waiting for its government reference.');
  } catch (e) {
    if (e instanceof HttpError && e.status === 402) {
      await write(
        env.DB,
        "UPDATE service_orders SET submitted_at=NULL,state='awaiting_funds',lease_until=0,next_check=? WHERE id=?",
        Date.now() + 300000,
        o.id,
      );
    } else await update(env, o.id, 'reconciling', 'We are checking whether the authority received the filing.');
  }
}
export async function serviceWork(env) {
  const mode = billingMode(env),
    now = Date.now();
  await write(
    env.DB,
    "UPDATE service_orders SET state='expired' WHERE state IN ('quoted','checkout') AND expires<=?",
    now,
  );
  const active = await rows(
    env.DB,
    `SELECT * FROM service_orders WHERE mode=? AND state IN ('paid','applicant','reconciling','fee_due','awaiting_funds')
    AND lease_until<? AND next_check<=? ORDER BY next_check,created LIMIT 8`,
    mode,
    now,
    now,
  );
  for (const o of active) {
    const claim = await write(
      env.DB,
      'UPDATE service_orders SET lease_until=? WHERE id=? AND state=? AND lease_until<?',
      Date.now() + 120000,
      o.id,
      o.state,
      now,
    );
    if (!claim.meta.changes) continue;
    try {
      await processOne(env, o);
    } catch {
      await write(
        env.DB,
        `UPDATE service_orders SET attempts=attempts+1,lease_until=0,next_check=?,
        state=CASE WHEN attempts>=4 THEN 'attention' ELSE state END,reason='We are checking the provider response. Your payment is recorded.' WHERE id=?`,
        Date.now() + 300000,
        o.id,
      );
    }
  }
  // Keep the quote PDF until late, valid payments have had time to settle.
  const stale = await rows(
    env.DB,
    `SELECT id FROM service_orders WHERE service='review' AND state IN ('expired','stale','refunded','complete')
    AND created<? AND pdf_removed=0 LIMIT 50`,
    now - 7 * 86400000,
  );
  for (const o of stale) {
    await env.DOCUMENTS.delete('review-orders/' + o.id);
    await write(env.DB, 'UPDATE service_orders SET pdf_removed=1 WHERE id=?', o.id);
  }
}
export async function opaigeWebhook(request, env) {
  if (!env.OPAIGE_WEBHOOK_SECRET) throw new HttpError(503, 'Provider callbacks are awaiting configuration.');
  const raw = await readBytes(request, 200000);
  const parts = Object.fromEntries(
    (request.headers.get('Opaige-Signature') || '').split(',').map((p) => p.trim().split('=')),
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
  const prefix = new TextEncoder().encode(parts.t + '.'),
    message = new Uint8Array(prefix.length + raw.length);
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
  if (typeof event.id !== 'string' || !event.id) throw new HttpError(400, 'Missing provider event ID.');
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE service_orders SET next_check=0 WHERE mode=? AND service='filing' AND (id=? OR remote_id=?) AND NOT EXISTS (SELECT 1 FROM filing_events WHERE id=?)`,
    ).bind(billingMode(env), event.data?.ref ?? '', event.data?.intake_id ?? '', event.id),
    env.DB.prepare('INSERT OR IGNORE INTO filing_events(id) VALUES(?)').bind(event.id),
  ]);
  return json({ received: true });
}
