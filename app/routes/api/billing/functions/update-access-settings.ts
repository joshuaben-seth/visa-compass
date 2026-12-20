import { endpoint, payload } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import { accessSettings } from '@db/schema.ts';
import { z } from 'zod';

const limit = z
  .string()
  .regex(/^\d{1,6}$/)
  .transform(Number);
const settingsSchema = z.object({
  pathwayLimit: z.union([z.literal('').transform(() => null), limit]),
  preparationLimit: limit,
});

export const updateAccessSettings = endpoint(
  { admin: 'billing' },
  async ({ request, env }) => {
    const settings = await payload(request, settingsSchema);
    await database(env.DB)
      .insert(accessSettings)
      .values({ id: 1, ...settings })
      .onConflictDoUpdate({ target: accessSettings.id, set: settings })
      .run();
    return { saved: true };
  },
);
