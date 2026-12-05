import isoCountries from 'i18n-iso-countries';
import countries from './countries.json' with { type: 'json' };
import type { Env } from './env.ts';

const names = new Map(countries.map((c) => [c.code, c.name]));
const code = (value) => {
  const raw = String(value?.value || value?.code || value || '').toUpperCase();
  const iso = raw.length === 3 ? isoCountries.alpha3ToAlpha2(raw) : raw;
  if (!names.has(iso)) throw new Error('Unrecognised country code in the catalogue');
  return iso;
};
const list = (data, key) => {
  const entries = Array.isArray(data) ? data : (data?.[key] ?? data?.data?.[key] ?? data?.data);
  if (!Array.isArray(entries)) throw new Error('Provider response did not contain ' + key);
  return entries;
};
function secureSource(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
  } catch {
    return '';
  }
}
function required(value, label) {
  if (typeof value !== 'string' || !value.trim()) throw new Error('Missing provider ' + label);
  return value.trim();
}
async function get(url, headers) {
  const response = await fetch(url, { headers, redirect: 'error', signal: AbortSignal.timeout(15000) });
  if (!response.ok)
    throw Object.assign(new Error('Provider request returned ' + response.status), {
      retryable: response.status === 429 || response.status >= 500,
    });
  return response.json<any>();
}
export type VisaRecord = ReturnType<typeof immigrationRoute>;
export function immigrationRoute(destination, route, checklist) {
  const country = code(destination),
    id = required(route.visa ?? route.code ?? route.id, 'route code');
  const title = required(route.name ?? route.title, 'route name');
  const category = {
    work: 'Work',
    employment: 'Work',
    study: 'Study',
    student: 'Study',
    residency: 'Residency',
    residence: 'Residency',
    visit: 'Visit',
    citizenship: 'Citizenship',
  }[String(route.category ?? route.type).toLowerCase()];
  if (!category) throw new Error('Unknown route category');
  const documents = list(checklist, 'documents').map((item) => ({ item, kind: 'document' }));
  const instructions = [...(checklist.steps || []), ...(checklist.requirements || [])].map((item) => ({
    item,
    kind: 'step',
  }));
  const steps = [...documents, ...instructions].map(({ item: s, kind }, i) => {
    const label = required(typeof s === 'string' ? s : (s.name ?? s.label ?? s.title), 'document name');
    const itemId = String(s.id || label)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    return {
      id: (kind === 'step' ? 'step-' : '') + (itemId || 'item-' + i),
      label,
      detail: String(s.description || s.detail || ''),
      document: kind === 'document' || s.document === true,
      ...(secureSource(s.source?.url ?? s.source) ? { source: secureSource(s.source?.url ?? s.source) } : {}),
      ...(Array.isArray(s.passport_countries) ? { passport_countries: s.passport_countries.map(code) } : {}),
      ...(Array.isArray(s.conditions) ? { conditions: s.conditions } : {}),
    };
  });
  if (new Set(steps.map((s) => s.id)).size !== steps.length) throw new Error('Duplicate checklist identifiers');
  const source = secureSource(
    route.source?.url ?? route.source ?? route.sources?.[0]?.url ?? checklist.sources?.[0]?.url,
  );
  const facts: Record<string, any> = {};
  for (const k of ['age_min', 'age_max', 'points', 'fee_amount', 'funds_amount'])
    if (route.facts?.[k] != null && Number.isFinite(Number(route.facts[k])) && Number(route.facts[k]) >= 0)
      facts[k] = String(route.facts[k]);
  for (const k of ['fee_currency', 'funds_currency'])
    if (/^[A-Z]{3}$/.test(route.facts?.[k] || '')) facts[k] = route.facts[k];
  for (const k of ['sponsorship', 'offer', 'admission'])
    if (['Yes', 'No', 'Conditional'].includes(route.facts?.[k])) facts[k] = route.facts[k];
  return {
    external: country + '-' + id,
    identity: id,
    country,
    name: names.get(country),
    title,
    category,
    summary: String(route.description ?? route.summary ?? ''),
    eligibility:
      typeof route.eligibility === 'string'
        ? route.eligibility
        : 'Check the issuing authority’s requirements for your circumstances.',
    requirements: steps,
    source,
    facts,
    passports: (route.eligibleNationalities ?? []).map(code),
    timing: String(route.processingTime?.label || ''),
    fees: '',
    rules: Array.isArray(route.conditions)
      ? route.conditions
      : route.eligibility || route.requirements?.length
        ? [{ label: 'Confirm the remaining eligibility requirements with the issuing authority.' }]
        : [],
    feeLines: Array.isArray(route.fee_lines) ? route.fee_lines : [],
    residences: (route.eligibleResidences || []).map(code),
    effective: route.effective_from || null,
    validUntil: route.expires_at ?? null,
    retail: null as null | { price: number; currency: string; government: number | null; service: number | null },
  };
}
export class ImmigrationOK {
  constructor(private env: Env) {}
  private read(path) {
    return get('https://api.immigrationok.com/api/public/v1' + path, {
      Authorization: 'Bearer ' + this.env.IMMIGRATIONOK_API_KEY,
    });
  }
  async page(cursor: any) {
    if (!this.env.IMMIGRATIONOK_API_KEY) throw new Error('ImmigrationOK key missing');
    if (!cursor.countries) {
      const meta = await this.read('/meta');
      const destinations =
        (this.env.IMMIGRATIONOK_DESTINATIONS?.trim()
          ? this.env.IMMIGRATIONOK_DESTINATIONS.split(',')
              .map((v) => v.trim())
              .filter(Boolean)
          : null) ?? list(meta.coverage ?? meta.data?.coverage ?? meta.data ?? meta, 'destinations');
      if (!destinations.length) throw new Error('No licensed destinations supplied');
      cursor = { countries: [...new Set(destinations.map(code))], routes: [], country: '' };
    }
    if (!cursor.routes.length) {
      cursor.country = cursor.countries.shift();
      if (!cursor.country) return { records: [], next: null };
      const result = await this.read('/pathways?destination=' + cursor.country);
      cursor.routes = list(result, 'pathways');
      if (result.next || result.links?.next || result.pagination?.next || result.meta?.has_more)
        throw new Error('Unrecognised ImmigrationOK pagination');
    }
    const records = await Promise.all(
      cursor.routes.splice(0, 8).map(async (route) => {
        const id = required(route.visa ?? route.code ?? route.id, 'route code');
        const result = await this.read(
          '/checklist?destination=' + cursor.country + '&visa=' + encodeURIComponent(id),
        );
        return immigrationRoute(cursor.country, route, result.data ?? result);
      }),
    );
    return { records, next: cursor.countries.length || cursor.routes.length ? cursor : null };
  }
}
export function sherpaRoutes(p): VisaRecord[] {
  if (p.status !== 'ACTIVE' || !['visa', 'eta', 'travel_authorization'].includes(String(p.type).toLowerCase()))
    return [];
  const external = required(p.productId, 'product ID'),
    title = required(p.name, 'product name');
  const pricing = p.pricing,
    priced = Number.isFinite(pricing?.price) && /^[A-Z]{3}$/.test(pricing.currency);
  const line = (type) => pricing?.breakdown?.find((b) => b.type === type)?.price ?? null;
  return list(p, 'destinations').map((d) => {
    const country = code(d);
    return {
      external: country + '-' + external,
      identity: [required(p.programId || external, 'program'), p.subType?.value].filter(Boolean).join('-'),
      country,
      name: names.get(country),
      title,
      category: 'Visit',
      summary: String(p.description || ''),
      eligibility: 'Check the passport, purpose and stay allowed for this travel permission.',
      requirements: [
        {
          id: 'supporting-files',
          label: 'Your supporting documents',
          detail:
            'Attach files you want to use for your application. Check the issuing authority for its required documents.',
          document: true,
        },
      ],
      source: secureSource(p.officialSourceUrl),
      facts:
        p.lengthOfStay?.unit === 'DAYS' && Number.isInteger(p.lengthOfStay.value)
          ? { max_stay_days: String(p.lengthOfStay.value) }
          : {},
      passports: list(p, 'eligibleNationalities').map(code),
      timing: String(p.processingTime?.label || ''),
      fees: '',
      validUntil: p.expiresAt ?? null,
      rules: p.travelPurposes?.length
        ? [
            {
              field: 'tripPurpose',
              unit: 'purpose',
              op: 'in',
              value: p.travelPurposes.map((t) => String(t.value).toLowerCase()),
              providerSource: 'sherpa',
              label: 'Permitted travel purpose',
            },
          ]
        : [],
      feeLines: [],
      residences: [],
      effective: null,
      retail: priced
        ? {
            price: pricing.price,
            currency: pricing.currency,
            government: line('GOVERNMENT_FEE'),
            service: line('APPLICATION_SERVICE_FEE'),
          }
        : null,
      variant: [
        p.subType?.label,
        p.numberOfEntries?.label,
        p.lengthOfStay?.label,
        p.validity?.label,
        ...(p.travelPurposes || []).map((v) => v.label),
      ]
        .filter(Boolean)
        .join(', '),
    };
  });
}
export class Sherpa {
  constructor(private env: Env) {}
  async page(cursor: any) {
    if (!this.env.SHERPA_API_KEY) throw new Error('Sherpa key missing');
    const base = 'https://api.joinsherpa.io/v2/products';
    const url = new URL(cursor.url || base + '?status=ACTIVE&consolidateProducts=false');
    if (url.origin !== 'https://api.joinsherpa.io' || url.pathname !== '/v2/products')
      throw new Error('Unexpected product page URL');
    const result = await get(url.href, { 'x-api-key': this.env.SHERPA_API_KEY });
    const next = result.links?.next ?? result.next ?? result.pagination?.next;
    if (!next && (result.has_more || result.meta?.has_more || result.pagination?.hasMore))
      throw new Error('Incomplete Sherpa product page');
    return {
      records: list(result, 'products').flatMap(sherpaRoutes),
      next: next ? { url: new URL(next, url).href } : null,
    };
  }
}
