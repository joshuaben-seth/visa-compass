import { purposes } from '@shared/visa-providers.ts';
import { z } from 'zod';
const money = z.union([z.string(), z.number()]);
export const providerSettingsPayload = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('provider'),
    id: z.string(),
    enabled: z.boolean(),
    purposes: z.array(z.enum(purposes)).max(purposes.length).optional(),
    ttl_days: z.coerce.number(),
    refresh_count: z.coerce.number().int().min(1).max(288).default(1),
    refresh_period: z.enum(['day', 'week']).default('day'),
    checklist_model: z.string().trim().max(180).optional(),
  }),
  z.object({
    action: z.literal('recover_intake'),
    id: z.string(),
    intake_id: z.string(),
  }),
  z.object({ action: z.literal('recheck'), id: z.string() }),
  z.object({ action: z.literal('sync'), id: z.string() }),
  z.object({
    action: z.literal('default'),
    service: z.string(),
    mode: z.string(),
    markup: money,
    currency: z.string(),
  }),
  z.object({
    action: z.literal('alias'),
    provider: z.string(),
    external_id: z.string(),
    pathway_id: z.string(),
  }),
  z.object({
    action: z.literal('offer'),
    pathway_id: z.string(),
    service: z.string(),
    route: z.string().default(''),
    enabled: z.boolean().default(false),
    currency: z.string(),
    supplier: money,
    government: money.optional(),
    expires: z.string(),
    cost_reference: z.string().optional(),
    markup_mode: z.string().nullable().optional(),
    markup: money.optional(),
  }),
]);
