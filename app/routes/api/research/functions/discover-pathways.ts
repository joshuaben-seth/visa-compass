import {
  categories,
  cleanValue,
  evidence,
  search,
  validateModel,
} from '@/routes/api/research/helpers/official-sources.ts';
import { discoveryPayload } from '@/routes/api/research/helpers/payloads.ts';
import { HttpError, json } from '@/routes/api/shared/http.ts';
import { endpoint, payload } from '@/routes/api/shared/index.ts';
import countries from '@shared/countries.json';
import type { Env } from '@workers/env.ts';
export async function discoverOfficialSources(request: Request, env: Env) {
  if (!env.OPENROUTER_API_KEY)
    throw new HttpError(503, 'Configure OPENROUTER_API_KEY to run research.');
  const input = await payload(request, discoveryPayload);
  const country = countries.find((c) => c.code === input.country);
  if (!country) throw new HttpError(400, 'Choose a valid destination country.');
  validateModel(input.model);

  if (!categories.includes(input.category))
    throw new HttpError(400, 'Choose a pathway purpose.');
  if (
    input.seen != null &&
    (!Array.isArray(input.seen) ||
      input.seen.some((t) => typeof t !== 'string' || t.length > 100))
  )
    throw new HttpError(400, 'Invalid route list.');
  const { data, sources } = await search(
    env,
    input.model,
    JSON.stringify({
      task: 'Find distinct currently available immigration and visa pathways for the country and purpose below. Search the official route index and subpages including regional routes. Consider family, humanitarian, investment, business, skilled, seasonal, transit and settlement routes as applicable. Include national-language searches. Return up to 15 previously unlisted titles. Set more true if more official routes remain. Empty results are valid.',
      country: country.name,
      purpose: input.category,
      alreadyListed: input.seen || [],
      format: {
        routes: [
          {
            title: 'English translation of the official route name',
            source: 'exact official URL (https)',
            confidence: 'integer 1 to 100',
            reason: 'evidence supporting existence',
          },
        ],
        more: 'boolean',
      },
    }),
  );
  if (!Array.isArray(data?.routes) || typeof data.more !== 'boolean')
    throw new HttpError(502, 'The model returned an invalid route list.');
  const routes = data.routes.flatMap((r) => {
    const proof = evidence(r, sources);
    const title = cleanValue('title', r?.title);
    return proof && title ? [{ title, ...proof }] : [];
  });
  if (data.routes.length && !routes.length)
    throw new HttpError(502, 'The discovered routes had no matching citations.');
  return json({ routes, more: data.more });
}
export const discoverPathways = endpoint(
  { admin: 'research' },
  async ({ request, env }) => discoverOfficialSources(request, env),
);
