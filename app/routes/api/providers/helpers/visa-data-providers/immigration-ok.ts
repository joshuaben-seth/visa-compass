import { CatalogueError } from './catalogue-error.ts';
import type { Facts, VisaRecord } from '@shared/domain.ts';
import type { Env } from '@workers/env.ts';
import { z } from 'zod';
import { checklistSchema, immigrationRouteSchema } from './feed-schemas.ts';
import type {
  FeedCursor,
  FeedPage,
  VisaCatalogueProvider,
} from './visa-catalogue-provider.ts';
import { names, code, list, required, secureSource, get } from './feed-utils.ts';

const immigrationCursorSchema = z.object({
  countries: z.array(z.string()).optional(),
  routes: z.array(immigrationRouteSchema).optional(),
  country: z.string().optional(),
});

export function immigrationRoute(
  destination: unknown,
  routeInput: unknown,
  checklistInput: unknown,
): VisaRecord {
  const route = immigrationRouteSchema.parse(routeInput);
  const checklist = checklistSchema.parse(checklistInput);
  const country = code(destination);
  const id = required(route.visa ?? route.code ?? route.id, 'route code');
  const title = required(route.name ?? route.title, 'route name');
  const categories: Record<string, string> = {
    work: 'Work',
    employment: 'Work',
    study: 'Study',
    student: 'Study',
    residency: 'Residency',
    residence: 'Residency',
    visit: 'Visit',
    citizenship: 'Citizenship',
  };
  const category = categories[String(route.category ?? route.type).toLowerCase()];
  if (!category) throw new CatalogueError('Unknown route category');
  const documents = checklist.documents.map((item) => ({
    item,
    kind: 'document',
  }));
  const instructions = [
    ...(checklist.steps || []),
    ...(checklist.requirements || []),
  ].map((item) => ({
    item,
    kind: 'step',
  }));
  const steps = [...documents, ...instructions].map(({ item: s, kind }, i) => {
    const label = required(
      typeof s === 'string' ? s : (s.name ?? s.label ?? s.title),
      'document name',
    );
    const itemId = String(s.id || label)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    return {
      id: (kind === 'step' ? 'step-' : '') + (itemId || 'item-' + i),
      label,
      detail: String(s.description || s.detail || ''),
      document: kind === 'document' || s.document === true,
      ...(secureSource(typeof s.source === 'object' ? s.source.url : s.source)
        ? {
            source: secureSource(
              typeof s.source === 'object' ? s.source.url : s.source,
            ),
          }
        : {}),
      ...(Array.isArray(s.passport_countries)
        ? { passport_countries: s.passport_countries.map(code) }
        : {}),
      ...(Array.isArray(s.conditions) ? { conditions: s.conditions } : {}),
    };
  });
  if (new Set(steps.map((s) => s.id)).size !== steps.length)
    throw new CatalogueError('Duplicate checklist identifiers');
  const source = secureSource(
    (typeof route.source === 'object' ? route.source.url : route.source) ??
      route.sources?.[0]?.url ??
      checklist.sources?.[0]?.url,
  );
  const facts: Facts = {};
  const routeFacts = route.facts ?? {};
  for (const k of ['age_min', 'age_max', 'points', 'fee_amount', 'funds_amount'])
    if (
      routeFacts[k] != null &&
      Number.isFinite(Number(routeFacts[k])) &&
      Number(routeFacts[k]) >= 0
    )
      facts[k] = String(routeFacts[k]);
  for (const k of ['fee_currency', 'funds_currency'])
    if (/^[A-Z]{3}$/.test(String(routeFacts[k] || ''))) facts[k] = routeFacts[k];
  for (const k of ['sponsorship', 'offer', 'admission'])
    if (['Yes', 'No', 'Conditional'].includes(String(routeFacts[k])))
      facts[k] = routeFacts[k];
  return {
    external: country + '-' + id,
    identity: id,
    country,
    name: names.get(country) ?? country,
    title,
    category,
    summary: String(route.description ?? route.summary ?? ''),
    eligibility:
      typeof route.eligibility === 'string'
        ? route.eligibility
        : 'Check the issuing authority’s requirements for your circumstances.',
    requirements: steps,
    checklistAvailable: steps.length > 0,
    source,
    facts,
    passports: (route.eligibleNationalities ?? []).map(code),
    timing: String(route.processingTime?.label || ''),
    fees: '',
    rules: Array.isArray(route.conditions)
      ? route.conditions
      : route.eligibility || route.requirements?.length
        ? [
            {
              label:
                'Confirm the remaining eligibility requirements with the issuing authority.',
            },
          ]
        : [],
    feeLines: Array.isArray(route.fee_lines) ? route.fee_lines : [],
    residences: (route.eligibleResidences || []).map(code),
    effective: route.effective_from || null,
    validUntil: route.expires_at ?? null,
    retail: null as null | {
      price: number;
      currency: string;
      government: number | null;
      service: number | null;
    },
  };
}

export class ImmigrationOK implements VisaCatalogueProvider {
  constructor(private env: Env) {}
  private read(path: string) {
    return get('https://api.immigrationok.com/api/public/v1' + path, {
      Authorization: 'Bearer ' + this.env.IMMIGRATIONOK_API_KEY,
    });
  }
  async page(input: FeedCursor): Promise<FeedPage> {
    let cursor = immigrationCursorSchema.parse(input);
    if (!this.env.IMMIGRATIONOK_API_KEY)
      throw new CatalogueError(
        'ImmigrationOK API key is missing (IMMIGRATIONOK_API_KEY).',
      );
    if (!cursor.countries) {
      const meta = await this.read('/meta');
      const destinations =
        (this.env.IMMIGRATIONOK_DESTINATIONS?.trim()
          ? this.env.IMMIGRATIONOK_DESTINATIONS.split(',')
              .map((v) => v.trim())
              .filter(Boolean)
          : null) ??
        list(meta.coverage ?? meta.data?.coverage ?? meta.data ?? meta, 'destinations');
      if (!destinations.length)
        throw new CatalogueError('No licensed destinations supplied');
      cursor = {
        countries: [...new Set(destinations.map(code))],
        routes: [],
        country: '',
      };
    }
    const countries = cursor.countries ?? [];
    const routes = cursor.routes ?? [];
    cursor = { ...cursor, countries, routes };
    if (!routes.length) {
      cursor.country = countries.shift();
      if (!cursor.country) return { records: [] as VisaRecord[], next: null };
      const result = await this.read('/pathways?destination=' + cursor.country);
      cursor.routes = list(result, 'pathways').map((route) =>
        immigrationRouteSchema.parse(route),
      );
      if (
        result.next ||
        result.links?.next ||
        result.pagination?.next ||
        result.meta?.has_more
      )
        throw new CatalogueError('Unrecognised ImmigrationOK pagination');
    }
    const records = await Promise.all(
      (cursor.routes ?? []).splice(0, 8).map(async (route) => {
        const id = required(route.visa ?? route.code ?? route.id, 'route code');
        const result = await this.read(
          '/checklist?destination=' +
            cursor.country +
            '&visa=' +
            encodeURIComponent(id),
        );
        return immigrationRoute(cursor.country, route, result.data ?? result);
      }),
    );
    return {
      records,
      next: countries.length || (cursor.routes ?? []).length ? cursor : null,
    };
  }
}
