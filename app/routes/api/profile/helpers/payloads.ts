import { z } from 'zod';
export const identityPayload = z.object({
  name: z.string().trim().min(1).max(80),
  photo: z.string().optional(),
});
export const matchingPayload = z.record(
  z.string(),
  z.union([z.string(), z.number(), z.null()]),
);
