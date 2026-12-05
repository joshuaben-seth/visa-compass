import { z } from 'zod';
import type { VisaRecord } from '@shared/domain.ts';
import { get } from './feed-utils.ts';
import type {
  FeedCursor,
  FeedPage,
  VisaCatalogueProvider,
} from './visa-catalogue-provider.ts';

const catalogues = [
  { slug: 'tourist-short-stay-visas', purpose: 'Visit' },
  { slug: 'work-visas', purpose: 'Work' },
  { slug: 'student-visas', purpose: 'Study' },
];
const entrySchema = z.object({
  base_path: z.string(),
  title: z.string(),
  description: z.string().optional(),
  document_type: z.string(),
  withdrawn: z.boolean().optional(),
});
const catalogueSchema = z.object({
  links: z.object({ children: z.array(entrySchema) }),
});

export function govUkRoutes(input: unknown, purpose: string): VisaRecord[] {
  return catalogueSchema.parse(input).links.children.flatMap((entry) => {
    if (
      entry.withdrawn ||
      !['guide', 'answer'].includes(entry.document_type) ||
      !/(visa|permit)/i.test(entry.title) ||
      !/^\/[a-z0-9-]+$/.test(entry.base_path) ||
      [
        '/check-uk-visa',
        '/uk-visa-sponsorship-employers',
        '/employee-lose-sponsor-licence',
      ].includes(entry.base_path)
    )
      return [];
    const source = 'https://www.gov.uk' + entry.base_path;
    return [
      {
        external: purpose + ':' + entry.base_path,
        identity: entry.base_path,
        country: 'GB',
        name: 'United Kingdom',
        title: entry.title,
        category: purpose,
        summary:
          entry.description ||
          'Official GOV.UK guidance. Read the route guidance for current requirements.',
        eligibility:
          'This catalogue lists official guidance. It does not establish your personal eligibility. Check the linked guidance for the rules and evidence for your circumstances.',
        requirements: [
          {
            id: 'official-guidance',
            label: 'Read the official route guidance',
            detail:
              'Follow the official guidance for eligibility, supporting documents, fees and how to apply. This catalogue does not supply a complete document checklist.',
            document: false,
            source,
          },
        ],
        checklistAvailable: false,
        source,
        facts: {},
        passports: [],
        residences: [],
        rules: [],
        feeLines: [],
        timing: '',
        fees: '',
        effective: null,
      },
    ];
  });
}

export class GovUk implements VisaCatalogueProvider {
  async page(input: FeedCursor): Promise<FeedPage> {
    const { section } = z
      .object({ section: z.number().int().min(0).max(2).default(0) })
      .parse(input);
    const catalogue = catalogues[section];
    const data = await get(
      'https://www.gov.uk/api/content/browse/visas-immigration/' + catalogue.slug,
      { Accept: 'application/json' },
    );
    return {
      records: govUkRoutes(data, catalogue.purpose),
      next: section < catalogues.length - 1 ? { section: section + 1 } : null,
    };
  }
}
