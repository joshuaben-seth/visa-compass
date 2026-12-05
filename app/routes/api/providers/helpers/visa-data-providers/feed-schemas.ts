import type { ConditionRule, FeeLine } from '@shared/domain.ts';
import { z } from 'zod';
const source = z.union([z.string(), z.object({ url: z.string() })]);
const checklistObject = z.object({
  id: z.union([z.string(), z.number()]).optional(),
  name: z.string().optional(),
  label: z.string().optional(),
  title: z.string().optional(),
  description: z.string().optional(),
  detail: z.string().optional(),
  document: z.boolean().optional(),
  source: source.optional(),
  passport_countries: z.array(z.unknown()).optional(),
  conditions: z.array(z.custom<ConditionRule>()).optional(),
});
export const checklistEntrySchema = z
  .union([z.string().transform((name) => ({ name })), checklistObject])
  .pipe(checklistObject);
export const immigrationRouteSchema = z.object({
  visa: z.string().optional(),
  code: z.string().optional(),
  id: z.string().optional(),
  name: z.string().optional(),
  title: z.string().optional(),
  category: z.string().optional(),
  type: z.string().optional(),
  description: z.string().optional(),
  summary: z.string().optional(),
  eligibility: z.unknown().optional(),
  requirements: z.array(z.unknown()).optional(),
  source: source.optional(),
  sources: z.array(z.object({ url: z.string() })).optional(),
  facts: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
  eligibleNationalities: z.array(z.unknown()).optional(),
  eligibleResidences: z.array(z.unknown()).optional(),
  processingTime: z.object({ label: z.string() }).optional(),
  conditions: z.array(z.custom<ConditionRule>()).optional(),
  fee_lines: z.array(z.custom<FeeLine>()).optional(),
  effective_from: z.string().optional(),
  expires_at: z.string().optional(),
});
export const checklistSchema = z.object({
  documents: z.array(checklistEntrySchema).default([]),
  steps: z.array(checklistEntrySchema).optional(),
  requirements: z.array(checklistEntrySchema).optional(),
  sources: z.array(z.object({ url: z.string() })).optional(),
});
export const sherpaProductSchema = z.object({
  status: z.string(),
  type: z.string(),
  productId: z.string(),
  name: z.string(),
  programId: z.string().optional(),
  description: z.string().optional(),
  officialSourceUrl: z.string().optional(),
  validity: z.object({ label: z.string() }).optional(),
  expiresAt: z.string().optional(),
  destinations: z.array(z.unknown()),
  eligibleNationalities: z.array(z.unknown()),
  subType: z
    .object({ value: z.string().optional(), label: z.string().optional() })
    .optional(),
  numberOfEntries: z.object({ label: z.string() }).optional(),
  lengthOfStay: z
    .object({ unit: z.string(), value: z.number(), label: z.string().optional() })
    .optional(),
  processingTime: z.object({ label: z.string() }).optional(),
  pricing: z
    .object({
      price: z.number(),
      currency: z.string(),
      breakdown: z.array(z.object({ type: z.string(), price: z.number() })).optional(),
    })
    .optional(),
  travelPurposes: z
    .array(z.object({ value: z.string(), label: z.string().optional() }))
    .optional(),
});
export interface FeedResponse {
  coverage?: unknown;
  data?: Record<string, unknown>;
  links?: { next?: string };
  next?: string;
  pagination?: { next?: string; hasMore?: boolean };
  meta?: { has_more?: boolean };
  has_more?: boolean;
  [key: string]: unknown;
}
