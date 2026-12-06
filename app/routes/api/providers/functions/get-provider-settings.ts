import { billingMode } from '@/routes/api/billing/helpers/access.ts';
import {
  checkoutReady,
  offerPrice,
  serviceDefaultsD,
  visaOffersO,
  visaProvidersP,
  visaSourcesS,
} from '@/routes/api/providers/helpers/pricing.ts';
import { json } from '@/routes/api/shared/http.ts';
import { endpoint } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import { and, asc, desc, eq, inArray, or, sql } from 'drizzle-orm';
export const getProviderSettings = endpoint({ admin: 'providers' }, async ({ env }) => {
  const [providers, defaults, offers, paths, sources, attention, refunds] =
    await Promise.all([
      database(env.DB)
        .select({
          id: schema.visaProviders.id,
          enabled: schema.visaProviders.enabled,
          purposes: schema.visaProviders.purposes,
          ttl_days: schema.visaProviders.ttlDays,
          checklist_model: schema.visaProviders.checklistModel,
          refresh_count: schema.visaProviders.refreshCount,
          refresh_period: schema.visaProviders.refreshPeriod,
          next_import_at: schema.visaProviders.nextImportAt,
          checked_at: schema.visaProviders.checkedAt,
          last_error: schema.visaProviders.lastError,
          run_id: schema.visaProviders.runId,
        })
        .from(schema.visaProviders)
        .all(),
      database(env.DB)
        .select({
          service: schema.serviceDefaults.service,
          mode: schema.serviceDefaults.mode,
          markup: schema.serviceDefaults.markup,
          currency: schema.serviceDefaults.currency,
        })
        .from(schema.serviceDefaults)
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
        .orderBy(asc(visaOffersO.pathwayId), asc(visaOffersO.service))
        .all(),
      database(env.DB)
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
        .all(),
      database(env.DB)
        .select({
          provider: visaSourcesS.provider,
          external_id: visaSourcesS.externalId,
          pathway_id: visaSourcesS.pathwayId,
          expires: visaSourcesS.expires,
          needs_mapping: visaSourcesS.needsMapping,
          title: sql<string>`json_extract(${visaSourcesS.payload},'$.title')`.as(
            'title',
          ),
          retail: sql<string>`json_extract(${visaSourcesS.payload},'$.retail')`.as(
            'retail',
          ),
        })
        .from(visaSourcesS)
        .innerJoin(
          visaProvidersP,
          and(
            eq(visaProvidersP.id, visaSourcesS.provider),
            eq(visaProvidersP.activeRun, visaSourcesS.run),
          ),
        )
        .orderBy(
          desc(visaSourcesS.needsMapping),
          asc(visaSourcesS.provider),
          asc(sql`title`),
        )
        .all(),
      database(env.DB)
        .select({
          id: schema.serviceOrders.id,
          service: schema.serviceOrders.service,
          state: schema.serviceOrders.state,
          reason: schema.serviceOrders.reason,
          remote_id: schema.serviceOrders.remoteId,
          intake_started: schema.serviceOrders.intakeStarted,
        })
        .from(schema.serviceOrders)
        .where(
          and(
            eq(schema.serviceOrders.mode, billingMode(env)),
            sql`${schema.serviceOrders.state} IN ('attention','refund_failed','fee_due','reconciling','awaiting_funds','applicant','extra_fee')`,
          ),
        )
        .orderBy(desc(schema.serviceOrders.created))
        .limit(100)
        .all(),
      database(env.DB)
        .select({
          order_id: schema.serviceRefunds.orderId,
          reference: schema.serviceRefunds.reference,
          state: schema.serviceRefunds.state,
          remote_id: schema.serviceRefunds.remoteId,
        })
        .from(schema.serviceRefunds)
        .where(
          and(
            eq(schema.serviceRefunds.mode, billingMode(env)),
            sql`(${schema.serviceRefunds.state}='failed' OR (${schema.serviceRefunds.state}='pending' AND ${schema.serviceRefunds.attempts}>1))`,
          ),
        )
        .orderBy(desc(sql`rowid`))
        .limit(100)
        .all(),
    ]);
  return json({
    providers,
    defaults,
    paths,
    sources,
    attention,
    refunds,
    checkoutReady: checkoutReady(env),
    checklistAgentReady: Boolean(env.OPENROUTER_API_KEY),
    offers: offers.map((o) => {
      try {
        return { ...o, price: offerPrice(o) };
      } catch {
        return { ...o, price: null };
      }
    }),
  });
});
