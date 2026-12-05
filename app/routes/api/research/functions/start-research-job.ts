import { validateModel } from '@/routes/api/research/helpers/official-sources.ts';
import { endpoint, HttpError, payload } from '@/routes/api/shared/index.ts';
import countries from '@shared/countries.json';
import { researchQueueSchema } from '@shared/research.ts';
export const startResearchJob = endpoint(
  { admin: 'research' },
  async ({ request, env, user }) => {
    const input = await payload(request, researchQueueSchema, 6_000_000);
    const country = countries.find((c) => c.code === input.country);
    if (
      !country ||
      !Array.isArray(input.routes) ||
      input.routes.some(
        (r) => !r?.key || !r.values?.title || !r.proofs || r.country !== country.code,
      ) ||
      (input.candidateKey && !input.routes.some((r) => r.key === input.candidateKey))
    )
      throw new HttpError(400, 'Choose a valid research queue.');
    if (!env.OPENROUTER_API_KEY)
      throw new HttpError(503, 'Configure OpenRouter to run research.');
    validateModel(input.model);
    return env.RESEARCH_JOBS.getByName(user.id).start(input, country.name);
  },
);
