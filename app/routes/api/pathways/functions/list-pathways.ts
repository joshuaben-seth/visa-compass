import { pathwayOverview } from '@shared/pathway-overview.ts';
import {
  endpoint,
  json,
  matchesETag,
  notModified,
  type JsonResponse,
} from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import { jsonItems } from '@db/json.ts';
import {
  currentVisaSources,
  directoryVersion,
  visaSources,
  visiblePathways,
} from '@db/schema.ts';
import type { PathwayCard } from '@shared/types.ts';
import { and, desc, eq, exists, min, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';

export const listPathways = endpoint(
  { public: true },
  async ({ request, env, ctx }): Promise<JsonResponse<PathwayCard[]>> => {
    const db = database(env.DB);
    const expiry = db
      .select({ expires: min(currentVisaSources.expires) })
      .from(currentVisaSources);
    const versionQuery = db
      .select({
        token:
          sql<string>`${directoryVersion.token} || '.' || date('now') || '.' || coalesce(${expiry},'')`.as(
            'token',
          ),
      })
      .from(directoryVersion)
      .where(eq(directoryVersion.id, 1));
    const version = (await versionQuery.get())?.token ?? '';
    const headers = {
      ETag: '"cards3.' + version + '"',
      'Cache-Control': 'private, no-cache',
    };
    if (matchesETag(request, headers.ETag)) return notModified(headers);
    const cacheKey = (token: string) =>
      new URL('/api/pathways?cards=v3.' + token, new URL(request.url).origin);
    const cached = await caches.default
      .match(cacheKey(version))
      .catch((): undefined => undefined);
    if (cached)
      return new Response(cached.body, {
        headers: { ...headers, 'Content-Type': 'application/json' },
      }) as JsonResponse<PathwayCard[]>;

    const chosen = alias(visaSources, 'chosen');
    const source = alias(visaSources, 'source');
    const selectedSource = db
      .select({ row: sql<number>`source.rowid`.as('row') })
      .from(source)
      .innerJoin(
        currentVisaSources,
        and(
          eq(source.provider, currentVisaSources.provider),
          eq(source.run, currentVisaSources.run),
          eq(source.externalId, currentVisaSources.externalId),
        ),
      )
      .where(eq(source.pathwayId, visiblePathways.id))
      .orderBy(desc(currentVisaSources.enabled), source.provider, source.externalId)
      .limit(1);
    const unrestricted = exists(
      db
        .select({ pathway: currentVisaSources.pathwayId })
        .from(currentVisaSources)
        .where(
          and(
            eq(currentVisaSources.pathwayId, visiblePathways.id),
            eq(
              sql<number>`json_array_length(${currentVisaSources.payload},'$.passports')`,
              0,
            ),
          ),
        ),
    );
    const passportItems = jsonItems(
      currentVisaSources.payload,
      '$.passports',
      'passport',
    );
    const eligiblePassports = db
      .select({
        countries: sql<string>`json_group_array(DISTINCT ${passportItems.value})`.as(
          'countries',
        ),
      })
      .from(currentVisaSources)
      .innerJoin(passportItems.source, sql`true`)
      .where(eq(currentVisaSources.pathwayId, visiblePathways.id));

    // Read the revision and cards in one snapshot when publication races a cache miss.
    const [state, cards] = await db.batch([
      versionQuery,
      db
        .select({
          id: visiblePathways.id,
          title:
            sql<string>`coalesce(json_extract(${chosen.payload},'$.title'),${visiblePathways.title})`.as(
              'title',
            ),
          country: visiblePathways.country,
          country_code: visiblePathways.countryCode,
          category: visiblePathways.category,
          summary:
            sql<string>`coalesce(json_extract(${chosen.payload},'$.summary'),${visiblePathways.summary})`.as(
              'summary',
            ),
          facts:
            sql<string>`coalesce(json_extract(${chosen.payload},'$.facts'),${visiblePathways.facts})`.as(
              'facts',
            ),
          image_id: visiblePathways.imageId,
          passport_countries:
            sql<string>`CASE WHEN ${visiblePathways.imported}=0 OR ${visiblePathways.editorOverride} THEN ${visiblePathways.passportCountries} WHEN ${unrestricted} THEN '[]' ELSE ${eligiblePassports} END`.as(
              'passport_countries',
            ),
        })
        .from(visiblePathways)
        .leftJoin(
          chosen,
          eq(
            sql<number>`chosen.rowid`,
            sql<number>`CASE WHEN ${visiblePathways.imported}=1 AND ${visiblePathways.editorOverride}=0 THEN ${selectedSource} END`,
          ),
        )
        .orderBy(visiblePathways.country, sql`title`),
    ]);
    const token = state[0]?.token ?? version;
    const response = json(
      cards.map(({ facts, ...card }) => ({
        ...card,
        overview: pathwayOverview(
          card.country,
          card.category,
          JSON.parse(facts || '{}') as Record<string, string | number>,
        ),
        passport_countries: JSON.parse(card.passport_countries) as string[],
      })),
      { headers: { 'Cache-Control': 'public, max-age=86400' } },
    );
    ctx.waitUntil(caches.default.put(cacheKey(token), response.clone()));
    response.headers.set('Cache-Control', headers['Cache-Control']);
    response.headers.set('ETag', '"cards3.' + token + '"');
    return response;
  },
);
