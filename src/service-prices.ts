import { minor, decimal } from './service-money.ts';
import { Opaige } from './opaige.ts';
import { body, first, HttpError, json, rows, write } from './http.ts';
import { beginImports, providerNames } from './visa-catalogue.ts';
import { billingMode } from './access.ts';

function rule(mode, value, currency) {
  if (mode === 'flat') {
    minor(value, currency);
    return;
  }
  if (mode !== 'percent' || !/^\d{1,4}(\.\d{1,2})?$/.test(String(value)))
    throw new HttpError(400, 'Enter a percentage with up to two decimal places.');
}
export function offerPrice(o) {
  const currency = o.currency,
    base = minor(o.supplier, currency),
    gov = minor(o.government, currency);
  const mode = o.markup_mode ?? o.default_mode,
    value = o.markup ?? o.default_markup;
  rule(mode, value, currency);
  if (mode === 'flat' && !o.markup_mode && currency !== o.default_currency)
    throw new HttpError(409, 'Set a flat markup in this offer’s currency.');
  const extra =
    mode === 'flat'
      ? minor(value, currency)
      : Number((BigInt(base) * BigInt(Math.round(Number(value) * 100)) + 5000n) / 10000n);
  return {
    service: o.service,
    route: o.route,
    currency,
    supplier: decimal(base, currency),
    government: decimal(gov, currency),
    markup: decimal(extra, currency),
    total: decimal(base + gov + extra, currency),
  };
}
const offersSql =
  'SELECT o.*,d.mode default_mode,d.markup default_markup,d.currency default_currency FROM visa_offers o JOIN service_defaults d USING(service)';
export async function availableQuote(env, planId, id) {
  if (typeof id === 'string' && id.startsWith('difference-')) {
    const parent = await first(
      env.DB,
      "SELECT quote,adjustment FROM service_orders WHERE id=? AND plan_id=? AND mode=? AND state='extra_fee'",
      id.slice(11),
      planId,
      billingMode(env),
    );
    if (!parent?.adjustment) throw new HttpError(409, 'There is no outstanding government fee.');
    const prior = JSON.parse(parent.quote);
    return {
      service: 'difference',
      route: prior.route,
      currency: prior.currency,
      total: parent.adjustment,
      government: parent.adjustment,
      supplier: '0',
      markup: '0',
    };
  }
  if (id === 'staff') {
    const s = await first(env.DB, 'SELECT fee,currency FROM review_settings');
    if (!s?.fee) throw new HttpError(409, 'Staff reviews are currently unavailable.');
    return {
      service: 'staff',
      currency: s.currency,
      supplier: null,
      markup: null,
      government: decimal(0, s.currency),
      total: s.fee,
      route: '',
    };
  }
  const o = await first(
    env.DB,
    offersSql +
      ` JOIN plans p ON o.pathway_id=p.pathway_id JOIN visible_pathways v ON v.id=p.pathway_id
    WHERE o.id=? AND p.id=? AND o.enabled=1 AND (SELECT enabled FROM visa_providers WHERE id='opaige')=1
    AND (v.imported=0 OR EXISTS (SELECT 1 FROM current_visa_sources c WHERE c.pathway_id=v.id AND c.enabled=1))
    AND o.expires>strftime('%Y-%m-%dT%H:%M:%fZ','now')`,
    id,
    planId,
  );
  if (!o) throw new HttpError(409, 'This service is currently unavailable.');
  return offerPrice(o);
}
export const checkoutReady = (env) =>
  Boolean(
    env.BACHS_API_KEY &&
      env.BACHS_WEBHOOK_SECRET &&
      (billingMode(env) !== 'live' || env.BACHS_SERVICE_CHECKOUT_VERIFIED === 'true'),
  );
export async function providersAdmin(request, env, ctx) {
  if (request.method === 'GET') {
    const [providers, defaults, offers, paths, sources, attention, refunds] = await Promise.all([
      rows(env.DB, 'SELECT id,enabled,ttl_days,checked_at,last_error,run_id FROM visa_providers'),
      rows(env.DB, 'SELECT * FROM service_defaults'),
      rows(env.DB, offersSql + ' ORDER BY pathway_id,service'),
      rows(
        env.DB,
        'SELECT id,title,country FROM pathways WHERE published=1 AND archived=0 AND (id IN (SELECT id FROM visible_pathways) OR id IN (SELECT s.pathway_id FROM visa_sources s JOIN visa_providers p ON p.id=s.provider AND p.active_run=s.run WHERE needs_mapping=1)) ORDER BY country,title',
      ),
      rows(
        env.DB,
        "SELECT s.provider,s.external_id,s.pathway_id,s.expires,s.needs_mapping,json_extract(payload,'$.title') title,json_extract(payload,'$.retail') retail FROM visa_sources s JOIN visa_providers p ON p.id=s.provider AND p.active_run=s.run ORDER BY needs_mapping DESC,provider,title",
      ),
      rows(
        env.DB,
        "SELECT id,service,state,reason,remote_id,intake_started FROM service_orders WHERE mode=? AND state IN ('attention','refund_failed','fee_due','reconciling','awaiting_funds','applicant','extra_fee') ORDER BY created DESC LIMIT 100",
        billingMode(env),
      ),
      rows(
        env.DB,
        "SELECT order_id,reference,state,remote_id FROM service_refunds WHERE mode=? AND (state='failed' OR (state='pending' AND attempts>1)) ORDER BY rowid DESC LIMIT 100",
        billingMode(env),
      ),
    ]);
    return json({
      providers,
      defaults,
      paths,
      sources,
      attention,
      refunds,
      checkoutReady: checkoutReady(env),
      offers: offers.map((o) => {
        try {
          return { ...o, price: offerPrice(o) };
        } catch {
          return { ...o, price: null };
        }
      }),
    });
  }
  if (request.method !== 'POST') throw new HttpError(405, 'Unsupported action.');
  const v = await body(request),
    db = env.DB;
  if (v.action === 'provider' && Object.hasOwn(providerNames, v.id)) {
    const ttl = Number(v.ttl_days);
    if (typeof v.enabled !== 'boolean' || !Number.isInteger(ttl) || ttl < 1 || ttl > 365)
      throw new HttpError(400, 'Enter the permitted data lifetime in days.');
    await write(
      db,
      `UPDATE visa_providers SET enabled=?,ttl_days=?,run_id=CASE WHEN ? THEN run_id ELSE NULL END WHERE id=?`,
      Number(v.enabled),
      ttl,
      Number(v.enabled),
      v.id,
    );
    if (v.enabled && v.id !== 'opaige') ctx.waitUntil(beginImports(env, v.id));
  } else if (v.action === 'recover_intake') {
    const o = await first(
      db,
      "SELECT id FROM service_orders WHERE mode=? AND id=? AND state='attention' AND service='filing' AND remote_id IS NULL AND intake_started IS NOT NULL",
      billingMode(env),
      v.id,
    );
    if (!o || !/^ci_[A-Za-z0-9_-]{1,100}$/.test(v.intake_id || ''))
      throw new HttpError(400, 'Enter the existing provider intake ID.');
    const intake = await new Opaige(env).request('/submissions/intakes/' + encodeURIComponent(v.intake_id));
    if (intake.ref !== o.id || intake.id !== v.intake_id)
      throw new HttpError(409, 'The provider reference does not match this order.');
    await write(
      db,
      "UPDATE service_orders SET state='applicant',remote_id=?,attempts=0,next_check=0,reason=NULL WHERE id=? AND remote_id IS NULL",
      intake.id,
      o.id,
    );
  } else if (v.action === 'recheck') {
    const changed = await write(
      db,
      "UPDATE service_orders SET state=CASE WHEN submitted_at IS NOT NULL THEN 'reconciling' WHEN remote_id IS NOT NULL THEN 'applicant' ELSE 'paid' END,next_check=0,lease_until=0,attempts=0 WHERE id=? AND mode=? AND state IN ('attention','awaiting_funds','fee_due','reconciling') AND lease_until<?",
      v.id,
      billingMode(env),
      Date.now(),
    );
    if (!changed.meta.changes) throw new HttpError(409, 'This order is already being checked.');
  } else if (v.action === 'sync' && ['sherpa', 'immigrationok'].includes(v.id))
    ctx.waitUntil(beginImports(env, v.id));
  else if (v.action === 'default' && ['review', 'filing'].includes(v.service)) {
    rule(v.mode, v.markup, v.currency);
    minor('0', v.currency);
    await write(
      db,
      'UPDATE service_defaults SET mode=?,markup=?,currency=? WHERE service=?',
      v.mode,
      String(v.markup),
      v.currency,
      v.service,
    );
  } else if (v.action === 'alias') {
    if (
      !(await first(db, 'SELECT id FROM pathways WHERE id=?', v.pathway_id)) ||
      !(await first(
        db,
        'SELECT 1 FROM visa_sources s JOIN visa_providers p ON s.provider=p.id AND s.run=p.active_run WHERE s.provider=? AND s.external_id=?',
        v.provider,
        v.external_id,
      ))
    )
      throw new HttpError(400, 'Choose a source and a pathway.');
    await write(
      db,
      'INSERT INTO visa_aliases VALUES (?,?,?) ON CONFLICT(provider,external_id) DO UPDATE SET pathway_id=excluded.pathway_id',
      v.provider,
      v.external_id,
      v.pathway_id,
    );
    ctx.waitUntil(beginImports(env, v.provider));
  } else if (v.action === 'offer' && ['review', 'filing'].includes(v.service)) {
    const pathway=await first(db,'SELECT country_code,category FROM visible_pathways WHERE id=?',v.pathway_id);
    if(!pathway) throw new HttpError(400,'Choose a listed pathway.');
    const filingCountries={'au-600':'AU','fr-schengen':'FR','de-schengen':'DE','nl-schengen':'NL','uk-visitor':'GB','ca-visitor':'CA'};
    if(v.service==='filing' && (pathway.category!=='Visit' || filingCountries[v.route]!==pathway.country_code))
      throw new HttpError(400,'Choose the supported visitor filing for this pathway’s destination.');
    const expiry = Date.parse(v.expires);
    if (!Number.isFinite(expiry)) throw new HttpError(400, 'Enter the date through which these costs are valid.');
    const gov = v.service === 'review' ? '0' : v.government;
    minor(v.supplier, v.currency);
    minor(gov, v.currency);
    const costRef = String(v.cost_reference || '').trim();
    if (costRef.length > 250 || (v.enabled && !costRef))
      throw new HttpError(400, 'Record where you verified the supplier cost before activating this offer.');
    if (v.markup_mode) rule(v.markup_mode, v.markup, v.currency);
    await write(
      db,
      `INSERT INTO visa_offers(id,pathway_id,service,route,enabled,currency,supplier,government,expires,markup_mode,markup,cost_reference,verified_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(pathway_id,service) DO UPDATE SET route=excluded.route,enabled=excluded.enabled,currency=excluded.currency,
      supplier=excluded.supplier,government=excluded.government,expires=excluded.expires,markup_mode=excluded.markup_mode,markup=excluded.markup,cost_reference=excluded.cost_reference,verified_at=excluded.verified_at`,
      crypto.randomUUID(),
      v.pathway_id,
      v.service,
      v.service === 'review' ? '' : v.route,
      Number(v.enabled === true),
      v.currency,
      String(v.supplier),
      String(gov),
      new Date(expiry).toISOString(),
      v.markup_mode || null,
      v.markup_mode ? String(v.markup) : null,
      costRef,
      new Date().toISOString(),
    );
  } else throw new HttpError(400, 'Unknown provider setting.');
  return json({ saved: true });
}
