import { HttpError, json, rate } from '@/routes/api/shared/http.ts';
import { endpoint, payload } from '@/routes/api/shared/index.ts';
import { translate } from '@/routes/api/translate/helpers/provider.ts';
import { z } from 'zod';
const requestSchema = z.object({
  phrases: z.array(z.string().trim().min(1)).min(1).max(96),
  target: z.string().regex(/^[a-z]{2,3}(?:-[A-Za-z]{2,4})?$/),
});
export const translateText = endpoint({ public: true }, async ({ request, env }) => {
  const { phrases, target } = await payload(request, requestSchema, 32000);
  if (
    !Array.isArray(phrases) ||
    !phrases.length ||
    phrases.length > 96 ||
    phrases.some((s) => typeof s !== 'string' || !s.trim()) ||
    phrases.join('').length > 6000 ||
    typeof target !== 'string' ||
    !/^[a-z]{2,3}(?:-[A-Za-z]{2,4})?$/.test(target)
  )
    throw new HttpError(400, 'Choose a language and a shorter passage.');
  await rate(
    env,
    'translation:' + (request.headers.get('CF-Connecting-IP') || 'local'),
    60,
    600000,
  );
  return json({ translations: await translate(env, phrases, target, 'en') });
});
