import { CatalogueError } from './catalogue-error.ts';
import type { VisaRecord } from '@shared/domain.ts';
import type { Env } from '@workers/env.ts';
import { z } from 'zod';
import { sherpaProductSchema } from './feed-schemas.ts';
import type {
  FeedCursor,
  FeedPage,
  VisaCatalogueProvider,
} from './visa-catalogue-provider.ts';
import { names, code, required, secureSource, get, list } from './feed-utils.ts';

export function sherpaRoutes(input: unknown): VisaRecord[] {
  const p = sherpaProductSchema.parse(input);
  if (
    p.status !== 'ACTIVE' ||
    !['visa', 'eta', 'travel_authorization'].includes(String(p.type).toLowerCase())
  )
    return [];
  const external = required(p.productId, 'product ID');
  const title = required(p.name, 'product name');
  const pricing = p.pricing;
  const priced =
    pricing && Number.isFinite(pricing.price) && /^[A-Z]{3}$/.test(pricing.currency);
  const line = (type: string) =>
    pricing?.breakdown?.find((b) => b.type === type)?.price ?? null;
  return list(p, 'destinations').map((d): VisaRecord => {
    const country = code(d);
    return {
      external: country + '-' + external,
      identity: [required(p.programId || external, 'program'), p.subType?.value]
        .filter(Boolean)
        .join('-'),
      country,
      name: names.get(country) ?? country,
      title,
      category: 'Visit',
      summary: String(p.description || ''),
      eligibility:
        'Check the passport, purpose and stay allowed for this travel permission.',
      requirements: [
        {
          id: 'supporting-files',
          label: 'Your supporting documents',
          detail:
            'Attach files you want to use for your application. Check the issuing authority for its required documents.',
          document: true,
        },
      ],
      checklistAvailable: false,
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

export class Sherpa implements VisaCatalogueProvider {
  constructor(private env: Env) {}
  async page(input: FeedCursor): Promise<FeedPage> {
    const cursor = z.object({ url: z.string().optional() }).parse(input);
    if (!this.env.SHERPA_API_KEY)
      throw new CatalogueError('Sherpa API key is missing (SHERPA_API_KEY).');
    const base = 'https://api.joinsherpa.io/v2/products';
    const url = new URL(
      cursor.url || base + '?status=ACTIVE&consolidateProducts=false',
    );
    if (url.origin !== 'https://api.joinsherpa.io' || url.pathname !== '/v2/products')
      throw new CatalogueError('Unexpected product page URL');
    const result = await get(url.href, { 'x-api-key': this.env.SHERPA_API_KEY });
    const next = result.links?.next ?? result.next ?? result.pagination?.next;
    if (
      !next &&
      (result.has_more || result.meta?.has_more || result.pagination?.hasMore)
    )
      throw new CatalogueError('Incomplete Sherpa product page');
    return {
      records: list(result, 'products').flatMap(sherpaRoutes),
      next: next ? { url: new URL(next, url).href } : null,
    };
  }
}
