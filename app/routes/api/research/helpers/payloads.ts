import { z } from 'zod';
export const discoveryPayload = z.object({
  country: z.string().regex(/^[A-Z]{2}$/),
  model: z.string().min(1).max(180),
  category: z.string(),
  seen: z.array(z.string().max(100)).optional(),
});
export const detailPayload = z.object({
  country: z.string().regex(/^[A-Z]{2}$/),
  model: z.string().min(1).max(180),
  title: z.string().min(1).max(100),
  source: z.string(),
  section: z.string().optional(),
  missing: z.array(z.string()).optional(),
});
