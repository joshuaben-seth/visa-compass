import { z } from 'zod';

export const checklistItemSchema = z.object({
  id: z.string(),
  label: z.string(),
  detail: z.string(),
  document: z.boolean(),
  documentTag: z.string().nullable().optional(),
  passport_countries: z.array(z.string()).optional(),
});
export const evidenceSchema = z.object({
  source: z.string(),
  reason: z.string(),
  confidence: z.number(),
  original: z.string().optional(),
});
export const researchValuesSchema = z
  .object({
    title: z.string(),
    source: z.string(),
    country_code: z.string().optional(),
    country: z.string().optional(),
    category: z.string().default(''),
    summary: z.string().default(''),
    eligibility: z.string().default(''),
    fees: z.string().default(''),
    timing: z.string().default(''),
    reviewed_on: z.string().default(''),
    passport_countries: z.array(z.string()).default([]),
    requirements: z.array(checklistItemSchema).default([]),
    facts: z
      .record(z.string(), z.union([z.string(), z.number(), z.null()]))
      .default({}),
  })
  .catchall(
    z.union([
      z.string(),
      z.number(),
      z.boolean(),
      z.null(),
      z.array(z.string()),
      z.array(checklistItemSchema),
      z.record(z.string(), z.union([z.string(), z.number(), z.null()])),
    ]),
  );
export const researchCandidateSchema = z.object({
  key: z.string(),
  country: z.string(),
  model: z.string().optional(),
  originalTitle: z.string().optional(),
  pending: z.boolean().optional(),
  values: researchValuesSchema,
  proofs: z.record(z.string(), evidenceSchema),
  sections: z.record(z.string(), z.boolean()).optional(),
  exemptions: z.record(z.string(), z.boolean()).optional(),
});
export const researchQueueSchema = z.object({
  country: z.string().regex(/^[A-Z]{2}$/),
  model: z.string().min(1).max(180),
  routes: z.array(researchCandidateSchema),
  candidateKey: z.string().nullable().optional(),
  completed: z.array(z.string()).default([]),
});
export type ResearchCandidate = z.infer<typeof researchCandidateSchema>;
export type ResearchValues = z.infer<typeof researchValuesSchema>;
export type ResearchEvidence = z.infer<typeof evidenceSchema>;
export type ResearchQueue = z.infer<typeof researchQueueSchema>;
export interface ResearchJobState {
  id: string;
  country: string;
  name: string;
  model: string;
  active: boolean;
  stopping: boolean;
  started: number;
  candidateKey: string | null;
  completed: string[];
  category: number;
  row: number;
  section: number;
  attempt: number;
  failures: number;
}
export interface DiscoveryResult {
  routes: { title: string; source: string; reason: string; confidence: number }[];
  more: boolean;
}
export interface ResearchDetail {
  values: Partial<ResearchValues>;
  proofs: Record<string, ResearchEvidence>;
  exemptions?: Record<string, boolean>;
}
