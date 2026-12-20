import { saveFilingPrice } from '../helpers/filing-pricing.ts';
import { validateModel } from '@/routes/api/research/helpers/official-sources.ts';
import { providerDefinitions } from '@shared/visa-providers.ts';
import { billingMode } from '@/routes/api/billing/helpers/access.ts';
import {
  advanceImports,
  providerNames,
} from '@/routes/api/providers/helpers/catalogue.ts';
import { queueCatalogueImports } from '@/routes/api/providers/helpers/catalogue-history.ts';
import { catalogueProviderIds } from '@/routes/api/providers/helpers/visa-data-providers/index.ts';
import { Opaige } from '@/routes/api/providers/helpers/opaige.ts';
import { providerSettingsPayload } from '@/routes/api/providers/helpers/payloads.ts';
import {
  visaProvidersP,
  visaSourcesS,
} from '@/routes/api/providers/helpers/pricing.ts';
import { HttpError, json } from '@/routes/api/shared/http.ts';
import { endpoint, payload } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import { and, eq, inArray, lt, sql } from 'drizzle-orm';
export const updateProviderSettings = endpoint(
  { admin: 'providers' },
  async ({ request, env, ctx }) => {
    const v = await payload(request, providerSettingsPayload);
    const db = env.DB;
    if (v.action === 'provider' && Object.hasOwn(providerNames, v.id)) {
      const ttl = Number(v.ttl_days);
      if (
        typeof v.enabled !== 'boolean' ||
        !Number.isInteger(ttl) ||
        ttl < 1 ||
        ttl > 365
      )
        throw new HttpError(400, 'Enter the permitted data lifetime in days.');
      const current = await database(db)
        .select()
        .from(schema.visaProviders)
        .where(eq(schema.visaProviders.id, v.id))
        .get();
      if (!current) throw new HttpError(404, 'Provider not found.');
      const selectedPurposes = v.purposes ?? current.purposes;
      const supportedPurposes = providerDefinitions[v.id].purposes;
      if (
        v.purposes &&
        selectedPurposes.some(
          (purpose) => !supportedPurposes.some((supported) => supported === purpose),
        )
      )
        throw new HttpError(400, 'Choose purposes supported by this provider.');
      if (v.enabled && !selectedPurposes.length)
        throw new HttpError(
          400,
          'Choose at least one purpose before enabling this provider.',
        );
      const checklistModel =
        v.checklist_model === undefined
          ? current.checklistModel
          : v.checklist_model || null;
      if (checklistModel) {
        if (!catalogueProviderIds.includes(v.id))
          throw new HttpError(
            400,
            'Checklist extraction is only available for catalogue providers.',
          );
        validateModel(checklistModel);
      }
      const checklistChanged = current.checklistModel !== checklistModel;
      const purposesChanged =
        JSON.stringify(selectedPurposes) !== JSON.stringify(current.purposes);
      const importSettingsChanged = purposesChanged || checklistChanged;
      const scheduleChanged =
        current.refreshCount !== v.refresh_count ||
        current.refreshPeriod !== v.refresh_period;
      const period = v.refresh_period === 'week' ? 604800000 : 86400000;
      const settings = database(db)
        .update(schema.visaProviders)
        .set({
          enabled: Number(v.enabled),
          purposes: selectedPurposes,
          ttlDays: ttl,
          refreshCount: v.refresh_count,
          checklistModel,
          refreshPeriod: v.refresh_period,
          nextImportAt: scheduleChanged
            ? Date.now() + Math.floor(period / v.refresh_count)
            : current.nextImportAt,
          runId: sql`CASE WHEN ${Number(v.enabled && !importSettingsChanged)} THEN ${schema.visaProviders.runId} ELSE NULL END`,
        })
        .where(eq(schema.visaProviders.id, v.id));

      if (!v.enabled || importSettingsChanged) {
        const store = database(db);
        const active = store
          .select({ id: schema.visaProviders.runId })
          .from(schema.visaProviders)
          .where(eq(schema.visaProviders.id, v.id));
        await store.batch([
          store
            .update(schema.catalogueRuns)
            .set({
              status: 'cancelled',
              reason: v.enabled
                ? 'Provider catalogue settings changed.'
                : 'Provider was disabled.',
              finishedAt: Date.now(),
              retryAt: null,
            })
            .where(inArray(schema.catalogueRuns.id, active)),
          settings,
        ]);
      } else await settings.run();
      if (
        v.enabled &&
        (!current.enabled || importSettingsChanged) &&
        catalogueProviderIds.includes(v.id)
      ) {
        await queueCatalogueImports(env, v.id, 'settings');
        ctx.waitUntil(advanceImports(env));
      }
    } else if (v.action === 'recover_intake') {
      const o = await database(db)
        .select({ id: schema.serviceOrders.id })
        .from(schema.serviceOrders)
        .where(
          and(
            eq(schema.serviceOrders.mode, billingMode(env)),
            eq(schema.serviceOrders.id, v.id),
            eq(schema.serviceOrders.state, 'attention'),
            eq(schema.serviceOrders.service, 'filing'),
            sql`${schema.serviceOrders.remoteId} IS NULL`,
            sql`${schema.serviceOrders.intakeStarted} IS NOT NULL`,
          ),
        )
        .get();
      if (!o || !/^ci_[A-Za-z0-9_-]{1,100}$/.test(v.intake_id || ''))
        throw new HttpError(400, 'Enter the existing provider intake ID.');
      const intake = await new Opaige(env).request(
        '/submissions/intakes/' + encodeURIComponent(v.intake_id),
      );
      if (intake.ref !== o.id || intake.id !== v.intake_id)
        throw new HttpError(409, 'The provider reference does not match this order.');
      await database(db)
        .update(schema.serviceOrders)
        .set({
          state: 'applicant',
          remoteId: intake.id,
          attempts: 0,
          nextCheck: 0,
          reason: null,
        })
        .where(
          and(
            eq(schema.serviceOrders.id, o.id),
            sql`${schema.serviceOrders.remoteId} IS NULL`,
          ),
        )
        .run();
    } else if (v.action === 'recheck') {
      const changed = await database(db)
        .update(schema.serviceOrders)
        .set({
          state: sql`CASE WHEN ${schema.serviceOrders.submittedAt} IS NOT NULL THEN 'reconciling' WHEN ${schema.serviceOrders.remoteId} IS NOT NULL THEN 'applicant' ELSE 'paid' END`,
          nextCheck: 0,
          leaseUntil: 0,
          attempts: 0,
        })
        .where(
          and(
            eq(schema.serviceOrders.id, v.id),
            eq(schema.serviceOrders.mode, billingMode(env)),
            sql`${schema.serviceOrders.state} IN ('attention','awaiting_funds','fee_due','reconciling')`,
            lt(schema.serviceOrders.leaseUntil, Date.now()),
          ),
        )
        .run();
      if (!changed.meta.changes)
        throw new HttpError(409, 'This order is already being checked.');
    } else if (v.action === 'sync' && catalogueProviderIds.includes(v.id)) {
      const [queued] = await queueCatalogueImports(env, v.id, 'manual');
      const existing = queued
        ? null
        : await database(db)
            .select({
              enabled: schema.visaProviders.enabled,
              runId: schema.visaProviders.runId,
            })
            .from(schema.visaProviders)
            .where(eq(schema.visaProviders.id, v.id))
            .get();
      if (!queued && !existing?.enabled)
        throw new HttpError(
          409,
          'Enable the provider before refreshing its catalogue.',
        );
      ctx.waitUntil(advanceImports(env));
      return json({ saved: true, runId: queued?.id ?? existing?.runId });
    } else if (
      (v.action === 'default' || v.action === 'offer') &&
      v.service === 'filing'
    ) {
      await saveFilingPrice(db, v);
    } else if (v.action === 'alias') {
      if (
        !(await database(db)
          .select({ id: schema.pathways.id })
          .from(schema.pathways)
          .where(eq(schema.pathways.id, v.pathway_id))
          .get()) ||
        !(await database(db)
          .select({ '1': sql<number>`${1}`.as('1') })
          .from(visaSourcesS)
          .innerJoin(
            visaProvidersP,
            and(
              eq(visaSourcesS.provider, visaProvidersP.id),
              eq(visaSourcesS.run, visaProvidersP.activeRun),
            ),
          )
          .where(
            and(
              eq(visaSourcesS.provider, v.provider),
              eq(visaSourcesS.externalId, v.external_id),
            ),
          )
          .get())
      )
        throw new HttpError(400, 'Choose a source and a pathway.');
      await database(db)
        .insert(schema.visaAliases)
        .values({
          provider: v.provider,
          externalId: v.external_id,
          pathwayId: v.pathway_id,
        })
        .onConflictDoUpdate({
          target: [schema.visaAliases.provider, schema.visaAliases.externalId],
          set: { pathwayId: sql`excluded.pathway_id` },
        })
        .run();
      await queueCatalogueImports(env, v.provider, 'mapping');
      ctx.waitUntil(advanceImports(env));
    } else throw new HttpError(400, 'Unknown provider setting.');
    return json({ saved: true });
  },
);
