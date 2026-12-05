import { validateModel } from '@/routes/api/research/helpers/official-sources.ts';
import { json } from '@/routes/api/shared/http.ts';
import { endpoint, payload } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
const requestSchema = z.object({ model: z.string() });
export const setResearchModel = endpoint(
  { admin: 'research' },
  async ({ request, env, user }) => {
    const { model } = await payload(request, requestSchema);
    validateModel(model);
    await database(env.DB)
      .update(schema.users)
      .set({ researchModel: model })
      .where(eq(schema.users.id, user.id))
      .run();
    return json({ saved: true });
  },
);
