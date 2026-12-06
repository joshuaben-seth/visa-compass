import { CatalogueError } from './catalogue-error.ts';
import { z } from 'zod';
import type { VisaRecord } from '@shared/domain.ts';
import { code, secureSource } from './feed-utils.ts';
import type {
  FeedCursor,
  FeedPage,
  VisaCatalogueProvider,
} from './visa-catalogue-provider.ts';

export const nomadFeedUrl =
  'https://raw.githubusercontent.com/hardcor3nl/nomad-visa-tracker/main/nomad-visa-tracker.json';
const detailSchema = z.object({
  text: z.string().nullable().optional(),
  basis: z.string().nullable().optional(),
  source: z.string().nullable().optional(),
  amount: z.number().nullable().optional(),
  currency: z.string().nullable().optional(),
  period: z.string().nullable().optional(),
});
const programmeSchema = z.object({
  id: z.string().min(1),
  iso2: z.string(),
  country: z.string().min(1),
  officialName: z.string().min(1),
  status: z.string(),
  officialSourceUrl: z.string(),
  checked: z.string(),
  statusNote: z.string().optional(),
  notes: z.string().optional(),
  minIncome: detailSchema,
  savingsAlternative: detailSchema,
  duration: detailSchema,
  governmentFee: detailSchema,
  processingTime: detailSchema,
  whereToApply: detailSchema,
  healthInsurance: detailSchema,
  dependants: detailSchema,
});

export function nomadTerminalRoutes(input: unknown): VisaRecord[] {
  return z
    .array(programmeSchema)
    .parse(input)
    .filter((programme) => programme.status === 'open')
    .map((programme) => {
      const source = secureSource(programme.officialSourceUrl);
      if (!source) throw new CatalogueError('Missing official programme source');
      const details = [
        ['income', 'Income requirement', programme.minIncome],
        ['savings', 'Savings or proof of funds', programme.savingsAlternative],
        ['duration', 'Length of stay', programme.duration],
        ['fees', 'Government fees', programme.governmentFee],
        ['apply', 'Where to apply', programme.whereToApply],
        ['insurance', 'Health insurance', programme.healthInsurance],
        ['dependants', 'Dependants', programme.dependants],
      ] as const;
      return {
        external: programme.id,
        identity: programme.id,
        country: code(programme.iso2),
        name: programme.country,
        title: programme.officialName,
        category: 'Digital nomad',
        summary: [
          programme.statusNote,
          'Data: Digital Nomad Visa Tracker by Nomad Terminal (CC BY 4.0). Dataset checked ' +
            programme.checked +
            '. Adapted for VisaCompass.',
        ]
          .filter(Boolean)
          .join(' '),
        eligibility: [
          'Verify the current rules against the official source before applying. This third-party dataset does not establish eligibility.',
          programme.notes,
        ]
          .filter(Boolean)
          .join(' '),
        requirements: [
          ...details.map(([id, label, detail]) => ({
            id,
            label,
            document: false,
            detail: [
              detail.text ||
                detail.basis ||
                'Not established by the dataset. Check the official source.',
              detail.amount == null
                ? ''
                : [detail.amount, detail.currency, detail.period]
                    .filter(Boolean)
                    .join(' '),
            ]
              .filter(Boolean)
              .join(' '),
            source: secureSource(detail.source) || source,
          })),
          {
            id: 'attribution',
            label: 'Data: Nomad Terminal',
            detail:
              'Digital Nomad Visa Tracker, CC BY 4.0. Adapted for VisaCompass. Verify the linked official rules.',
            document: false,
            source: 'https://nomadterminal.com/visas/',
          },
        ],
        source,
        checklistAvailable: false,
        facts: {
          ...(programme.duration.amount != null &&
          programme.duration.period === 'months'
            ? { stay_months: programme.duration.amount }
            : {}),
          ...(programme.governmentFee.amount != null && programme.governmentFee.currency
            ? {
                fee_amount: programme.governmentFee.amount,
                fee_currency: programme.governmentFee.currency,
              }
            : {}),
        },
        passports: [],
        residences: [],
        rules: [],
        feeLines: [],
        timing: programme.processingTime.text || '',
        fees: programme.governmentFee.text || '',
        effective: null,
      };
    });
}

export class NomadTerminal implements VisaCatalogueProvider {
  async page(_input: FeedCursor): Promise<FeedPage> {
    const response = await fetch(nomadFeedUrl, {
      headers: { Accept: 'application/json' },
      redirect: 'manual',
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw CatalogueError.response(response.status);
    return { records: nomadTerminalRoutes(await response.json()), next: null };
  }
}
