import { minor } from '@/routes/api/billing/helpers/money.ts';
import { HttpError } from '@/routes/api/shared/http.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import type { Env } from '@workers/env.ts';
import { and, asc, eq, inArray, or, sql } from 'drizzle-orm';
import type { z } from 'zod';
import type { providerSettingsPayload } from './payloads.ts';
import { offerPrice, rule, serviceDefaultsD, visaOffersO } from './pricing.ts';

export function filingPaths(env: Env) {
  return database(env.DB)
    .select({
      id: schema.pathways.id,
      title: schema.pathways.title,
      country: schema.pathways.country,
    })
    .from(schema.pathways)
    .where(
      and(
        eq(schema.pathways.published, 1),
        eq(schema.pathways.archived, 0),
        or(
          inArray(
            schema.pathways.id,
            database(env.DB)
              .select({ id: schema.visiblePathways.id })
              .from(schema.visiblePathways),
          ),
          inArray(
            schema.pathways.id,
            database(env.DB)
              .select({ id: schema.visaSources.pathwayId })
              .from(schema.visaSources)
              .innerJoin(
                schema.visaProviders,
                and(
                  eq(schema.visaProviders.id, schema.visaSources.provider),
                  eq(schema.visaProviders.activeRun, schema.visaSources.run),
                ),
              )
              .where(eq(schema.visaSources.needsMapping, 1)),
          ),
        ),
      ),
    )
    .orderBy(asc(schema.pathways.country), asc(schema.pathways.title))
    .all();
}

export async function filingPrices(env: Env) {
  const [defaults, offers, paths] = await Promise.all([
    database(env.DB)
      .select({
        service: schema.serviceDefaults.service,
        mode: schema.serviceDefaults.mode,
        markup: schema.serviceDefaults.markup,
        currency: schema.serviceDefaults.currency,
      })
      .from(schema.serviceDefaults)
      .where(eq(schema.serviceDefaults.service, 'filing'))
      .all(),
    database(env.DB)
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
      .where(eq(visaOffersO.service, 'filing'))
      .orderBy(asc(visaOffersO.pathwayId), asc(visaOffersO.service))
      .all(),
    filingPaths(env),
  ]);
  return {
    defaults,
    paths,
    offers: offers.map((offer) => {
      try {
        return { ...offer, price: offerPrice(offer) };
      } catch {
        return { ...offer, price: null };
      }
    }),
  };
}

type FilingPrice = Extract<
  z.infer<typeof providerSettingsPayload>,
  { action: 'default' | 'offer' }
>;

export async function saveFilingPrice(db: D1Database, v: FilingPrice) {
  if (v.action === 'default') {
    rule(v.mode, v.markup, v.currency);
    minor('0', v.currency);
    await database(db)
      .update(schema.serviceDefaults)
      .set({ mode: v.mode, markup: String(v.markup), currency: v.currency })
      .where(eq(schema.serviceDefaults.service, v.service))
      .run();
    return;
  }
  const pathway = await database(db)
    .select({
      country_code: schema.visiblePathways.countryCode,
      category: schema.visiblePathways.category,
    })
    .from(schema.visiblePathways)
    .where(eq(schema.visiblePathways.id, v.pathway_id))
    .get();
  if (!pathway) throw new HttpError(400, 'Choose a listed pathway.');
  const filingCountries: Record<string, string> = {
    'au-600': 'AU',
    'fr-schengen': 'FR',
    'de-schengen': 'DE',
    'nl-schengen': 'NL',
    'uk-visitor': 'GB',
    'ca-visitor': 'CA',
  };
  if (
    v.service === 'filing' &&
    (pathway.category !== 'Visit' || filingCountries[v.route] !== pathway.country_code)
  )
    throw new HttpError(
      400,
      'Choose the supported visitor filing for this pathway’s destination.',
    );
  const expiry = Date.parse(v.expires);
  if (!Number.isFinite(expiry))
    throw new HttpError(400, 'Enter the date through which these costs are valid.');
  const gov = v.government;
  minor(v.supplier, v.currency);
  minor(gov, v.currency);
  const costRef = String(v.cost_reference || '').trim();
  if (costRef.length > 250 || (v.enabled && !costRef))
    throw new HttpError(
      400,
      'Record where you verified the supplier cost before activating this offer.',
    );
  if (v.markup_mode) rule(v.markup_mode, v.markup, v.currency);
  await database(db)
    .insert(schema.visaOffers)
    .values({
      id: crypto.randomUUID(),
      pathwayId: v.pathway_id,
      service: v.service,
      route: v.route,
      enabled: Number(v.enabled === true),
      currency: v.currency,
      supplier: String(v.supplier),
      government: String(gov),
      expires: new Date(expiry).toISOString(),
      markupMode: v.markup_mode || null,
      markup: v.markup_mode ? String(v.markup) : null,
      costReference: costRef,
      verifiedAt: new Date().toISOString(),
    })
    .onConflictDoUpdate({
      target: [schema.visaOffers.pathwayId, schema.visaOffers.service],
      set: {
        route: sql`excluded.route`,
        enabled: sql`excluded.enabled`,
        currency: sql`excluded.currency`,
        supplier: sql`excluded.supplier`,
        government: sql`excluded.government`,
        expires: sql`excluded.expires`,
        markupMode: sql`excluded.markup_mode`,
        markup: sql`excluded.markup`,
        costReference: sql`excluded.cost_reference`,
        verifiedAt: sql`excluded.verified_at`,
      },
    })
    .run();
}
