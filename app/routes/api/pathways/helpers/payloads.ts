import { pathwayBulkLimit } from '@shared/publication.ts';
import { purposes } from '@shared/visa-providers.ts';
import { evidenceSchema } from '@shared/research.ts';
import { z } from 'zod';
const requirement = z.object({
  id: z.string(),
  label: z.string(),
  detail: z.string(),
  document: z.boolean().default(false),
  documentTag: z.string().nullable().optional(),
  passport_countries: z.array(z.string()).optional(),
  source: z.string().max(600).optional(),
});
export const pathwayPayload = z.object({
  id: z.string().optional(),
  title: z.string(),
  country_code: z.string(),
  category: z.enum(purposes),
  summary: z.string(),
  eligibility: z.string(),
  requirements: z.array(requirement).max(15),
  source: z.string(),
  fees: z.string().optional(),
  timing: z.string().optional(),
  published: z.boolean().default(false),
  reviewed_on: z.string(),
  revision: z.number().int().optional(),
  passport_countries: z.array(z.string()).optional(),
  facts: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
  card_image: z.string().max(680000).optional(),
  note: z.string().optional(),
  research: z
    .object({ model: z.string(), proofs: z.record(z.string(), evidenceSchema) })
    .nullable()
    .optional(),
});

export const pathwaySelectionPayload = z.object({
  ids: z.array(z.string().min(1).max(200)).min(1).max(pathwayBulkLimit),
});
