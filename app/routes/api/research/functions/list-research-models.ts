import { provider } from '@/routes/api/research/helpers/official-sources.ts';
import { json } from '@/routes/api/shared/http.ts';
import { endpoint } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import { eq } from 'drizzle-orm';
export const listResearchModels = endpoint(
  { admin: 'research' },
  async ({ env, user }) => {
    if (!env.OPENROUTER_API_KEY)
      return json({
        configured: false,
        preferred: null,
        models: [] as { id: string; name: string }[],
      });
    const result = await provider(env, 'models/user');
    const preference = await database(env.DB)
      .select({ research_model: schema.users.researchModel })
      .from(schema.users)
      .where(eq(schema.users.id, user.id))
      .get();
    return json({
      configured: true,
      preferred: preference?.research_model ?? null,
      models: (result.data ?? [])
        .filter((m) => m.architecture?.output_modalities?.includes('text'))
        .map((m) => ({ id: m.id, name: m.name }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    });
  },
);
