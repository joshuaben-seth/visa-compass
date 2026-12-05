import { HttpError } from '@/routes/api/shared/http.ts';
import type { ResearchModelResult } from '@shared/provider-types.ts';
import { type Env } from '@workers/env.ts';
import { francAll } from 'franc-min';

export async function translate(
  env: Env,
  phrases: string[],
  target: string,
  source?: string,
) {
  if (!env.GOOGLE_TRANSLATE_API_KEY) {
    const separator = '\n' + crypto.randomUUID() + '\n';
    const response = await fetch('https://www.apertium.org/apy/translate', {
      method: 'POST',
      body: new URLSearchParams({
        langpair: source + '|' + (target === 'hr' ? 'hbs_HR' : target),
        q: phrases.join(separator),
        markUnknown: 'no',
      }),
      signal: AbortSignal.timeout(25000),
    }).catch(() => {
      throw new HttpError(503, 'Translation timed out. Try again.');
    });
    if (!response.ok)
      throw new HttpError(503, 'This translation is unavailable. Try again.');
    const result = await response.json<{
      responseData?: { translatedText?: string };
    }>();
    const lines = result.responseData?.translatedText?.split(separator);
    if (!lines || lines.length !== phrases.length)
      throw new HttpError(503, 'This translation is unavailable. Try again.');
    return lines;
  }
  const response = await fetch(
    'https://translation.googleapis.com/language/translate/v2',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': env.GOOGLE_TRANSLATE_API_KEY,
      },
      body: JSON.stringify({
        q: phrases,
        target,
        source,
        format: 'text',
        model: 'nmt',
      }),
      signal: AbortSignal.timeout(25000),
    },
  ).catch(() => {
    throw new HttpError(503, 'Translation timed out. Try again.');
  });
  const translations =
    response.ok &&
    (await response.json<{ data?: { translations?: { translatedText: string }[] } }>())
      .data?.translations;
  if (
    !Array.isArray(translations) ||
    translations.length !== phrases.length ||
    translations.some((x) => typeof x.translatedText !== 'string')
  )
    throw new HttpError(503, 'Translation is temporarily unavailable. Try again.');
  return translations.map((x) => x.translatedText);
}

// Translate prose only. The source URLs, confidence scores, identifiers and controlled values
// must survive translation exactly as they came back from research.
export async function englishResearch<Data extends ResearchModelResult>(
  env: Env,
  data: Data,
) {
  if (!data) return data;
  const slots: [Record<string, unknown>, string][] = [];
  function add(obj: Record<string, unknown> | undefined, key: string) {
    if (typeof obj?.[key] === 'string' && obj[key].trim()) slots.push([obj, key]);
  }
  for (const row of Array.isArray(data.routes) ? data.routes : []) {
    add(row, 'title');
    add(row, 'reason');
  }
  for (const [key, entry] of Object.entries(data.fields || {})) {
    if (['summary', 'eligibility', 'fees', 'timing'].includes(key)) add(entry, 'value');
    add(entry, 'reason');
  }
  for (const row of Array.isArray(data.steps) ? data.steps : [])
    for (const key of ['label', 'detail', 'reason']) add(row, key);
  const groups = new Map<string | undefined, [Record<string, unknown>, string][]>();
  for (const slot of slots) {
    const phrase = String(slot[0][slot[1]]);
    let source = data.language || 'en';
    if (!env.GOOGLE_TRANSLATE_API_KEY && phrase.length >= 28) {
      const [top, next] = francAll(phrase);
      if (next && top[1] - next[1] > 0.12) source = top[0];
    }
    if (!env.GOOGLE_TRANSLATE_API_KEY && ['en', 'eng'].includes(source)) continue;
    const key = env.GOOGLE_TRANSLATE_API_KEY ? undefined : source;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)?.push(slot);
  }
  for (const [source, group] of groups) {
    for (let i = 0; i < group.length; i += 32) {
      const batch = group.slice(i, i + 32);
      const translated = await translate(
        env,
        batch.map(([obj, key]) => String(obj[key])),
        'en',
        source,
      );
      batch.forEach(([obj, key], n) => {
        obj[key] = translated[n];
      });
    }
  }
  return data;
}
