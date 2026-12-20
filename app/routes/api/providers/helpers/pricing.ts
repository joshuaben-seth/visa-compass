import { billingMode } from '@/routes/api/billing/helpers/access.ts';
import { decimal, minor } from '@/routes/api/billing/helpers/money.ts';
import { HttpError } from '@/routes/api/shared/http.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import type { ServiceQuote, VisaOffer } from '@shared/domain.ts';
import type { Env } from '@workers/env.ts';
import { and, eq, exists, gt, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
export const visaOffersO = alias(schema.visaOffers, 'o');
export const serviceDefaultsD = alias(schema.serviceDefaults, 'd');
export const plansP = alias(schema.plans, 'p');
export const visiblePathwaysV = schema.visiblePathways;
export const visaSourcesS = alias(schema.visaSources, 's');
export const visaProvidersP = alias(schema.visaProviders, 'p');

export function rule(mode: string, value: unknown, currency: string) {
  if (mode === 'flat') {
    minor(value, currency);
    return;
  }
  if (mode !== 'percent' || !/^\d{1,4}(\.\d{1,2})?$/.test(String(value)))
    throw new HttpError(400, 'Enter a percentage with up to two decimal places.');
}

export function offerPrice(
  o: Pick<VisaOffer, 'service' | 'route' | 'currency' | 'supplier' | 'government'> &
    Partial<Pick<VisaOffer, 'markup_mode' | 'markup'>> & {
      default_mode: string;
      default_markup: string;
      default_currency: string;
    },
) {
  const currency = o.currency;
  const base = minor(o.supplier, currency);
  const gov = minor(o.government, currency);
  const mode = o.markup_mode ?? o.default_mode;
  const value = o.markup ?? o.default_markup;
  rule(mode, value, currency);
  if (mode === 'flat' && !o.markup_mode && currency !== o.default_currency)
    throw new HttpError(409, 'Set a flat markup in this offer’s currency.');
  const extra =
    mode === 'flat'
      ? minor(value, currency)
      : Number(
          (BigInt(base) * BigInt(Math.round(Number(value) * 100)) + 5000n) / 10000n,
        );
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

export async function availableQuote(
  env: Env,
  planId: string,
  id: unknown,
): Promise<ServiceQuote> {
  if (typeof id === 'string' && id.startsWith('difference-')) {
    const parent = await database(env.DB)
      .select({
        quote: schema.serviceOrders.quote,
        adjustment: schema.serviceOrders.adjustment,
      })
      .from(schema.serviceOrders)
      .where(
        and(
          eq(schema.serviceOrders.id, id.slice(11)),
          eq(schema.serviceOrders.planId, planId),
          eq(schema.serviceOrders.mode, billingMode(env)),
          eq(schema.serviceOrders.state, 'extra_fee'),
        ),
      )
      .get();
    if (!parent?.adjustment)
      throw new HttpError(409, 'There is no outstanding government fee.');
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
  if (id === 'staff') return staffQuote(env, planId);
  const o = await database(env.DB)
    .select({
      id: visaOffersO.id,
      pathway_id: visaOffersO.pathwayId,
      service: visaOffersO.service,
      route: visaOffersO.route,
      enabled: visaOffersO.enabled,
      currency: visaOffersO.currency,
      supplier: visaOffersO.supplier,
      government: visaOffersO.government,
      cost_reference: visaOffersO.costReference,
      verified_at: visaOffersO.verifiedAt,
      expires: visaOffersO.expires,
      markup_mode: visaOffersO.markupMode,
      markup: visaOffersO.markup,
      default_mode: serviceDefaultsD.mode,
      default_markup: serviceDefaultsD.markup,
      default_currency: serviceDefaultsD.currency,
    })
    .from(visaOffersO)
    .innerJoin(serviceDefaultsD, eq(serviceDefaultsD.service, visaOffersO.service))
    .innerJoin(plansP, eq(visaOffersO.pathwayId, plansP.pathwayId))
    .innerJoin(visiblePathwaysV, eq(visiblePathwaysV.id, plansP.pathwayId))
    .where(
      and(
        eq(visaOffersO.id, String(id)),
        eq(visaOffersO.service, 'filing'),
        eq(plansP.id, planId),
        eq(visaOffersO.enabled, 1),
        exists(
          database(env.DB)
            .select({ id: schema.visaProviders.id })
            .from(schema.visaProviders)
            .where(
              and(
                eq(schema.visaProviders.id, 'opaige'),
                sql`instr(${schema.visaProviders.purposes},json_quote(${visiblePathwaysV.category})) > 0`,
                eq(schema.visaProviders.enabled, 1),
              ),
            ),
        ),
        or(
          eq(visiblePathwaysV.imported, 0),
          exists(
            database(env.DB)
              .select({ pathwayId: schema.currentVisaSources.pathwayId })
              .from(schema.currentVisaSources)
              .where(
                and(
                  eq(schema.currentVisaSources.pathwayId, visiblePathwaysV.id),
                  eq(schema.currentVisaSources.enabled, 1),
                ),
              ),
          ),
        ),
        gt(visaOffersO.expires, sql`strftime('%Y-%m-%dT%H:%M:%fZ','now')`),
      ),
    )
    .get();
  if (!o) throw new HttpError(409, 'This service is currently unavailable.');
  return offerPrice(o);
}

async function staffQuote(env: Env, planId?: string): Promise<ServiceQuote> {
  const db = database(env.DB);
  const settings = await db.select().from(schema.reviewSettings).get();
  if (!settings?.fee)
    throw new HttpError(409, 'Staff reviews are currently unavailable.');
  const completed =
    planId &&
    settings.repeatFee &&
    (await db
      .select({ id: schema.serviceOrders.id })
      .from(schema.serviceOrders)
      .where(
        and(
          eq(schema.serviceOrders.planId, planId),
          eq(schema.serviceOrders.mode, billingMode(env)),
          eq(schema.serviceOrders.service, 'staff'),
          eq(schema.serviceOrders.state, 'complete'),
        ),
      )
      .get());
  return {
    service: 'staff',
    currency: settings.currency,
    supplier: null,
    markup: null,
    government: decimal(0, settings.currency),
    total: completed && settings.repeatFee ? settings.repeatFee : settings.fee,
    ...(completed ? { repeat: true } : { recheck: settings.repeatFee ?? undefined }),
    route: '',
  };
}

export async function reviewPreview(env: Env) {
  if (!checkoutReady(env, 'staff')) return null;
  try {
    const { currency, total, recheck } = await staffQuote(env);
    return { currency, total, recheck };
  } catch (error) {
    if (error instanceof HttpError && error.status === 409) return null;
    throw error;
  }
}

// Human reviews have no external supplier fee. Issued checkouts retain their quoted price.
export const checkoutReady = (env: Env, service = 'filing') =>
  Boolean(
    env.BACHS_API_KEY &&
    env.BACHS_WEBHOOK_SECRET &&
    (service === 'staff' ||
      billingMode(env) !== 'live' ||
      env.BACHS_SERVICE_CHECKOUT_VERIFIED === 'true'),
  );
