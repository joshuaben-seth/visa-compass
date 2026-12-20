import { pathwayId } from '@/routes/api/shared/validation.ts';
import { z } from 'zod';
export const applicationPayload = z.object({
  pathwayId,
  passport: z.string().optional(),
});
export const refreshPayload = z.object({ passport: z.string().optional() });
export const notePayload = z.object({ note: z.string().max(4000) });
export const checkPayload = z.object({ complete: z.boolean() });
export const quotePayload = z.object({
  action: z.literal('quote'),
  offer: z.string().min(1),
  consent: z.boolean().optional(),
  providerConsent: z.boolean().optional(),
  accepted: z.boolean().optional(),
  files: z.array(z.string()).optional(),
  purpose: z.string().optional(),
  from: z.string().optional(),
  depart: z.string().optional(),
  returnDate: z.string().optional(),
  nationality: z.string().optional(),
  name: z.string().optional(),
});
export const servicePayload = z.discriminatedUnion('action', [
  quotePayload,
  z.object({
    action: z.literal('pay'),
    id: z.string().min(1),
    accepted: z.boolean(),
    payment: z.enum(['hosted', 'hosted-save', 'card']).default('hosted'),
  }),
  z.object({ action: z.literal('cancel'), id: z.string().min(1) }),
]);
export type ServicePayload = z.infer<typeof quotePayload>;
