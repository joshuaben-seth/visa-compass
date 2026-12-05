import { HttpError, json, rate } from '@/routes/api/shared/http.ts';
import { endpoint, payload } from '@/routes/api/shared/index.ts';
import { quizSteps } from '@/routes/quiz/options.tsx';
import { welcomeResponses } from '@db/analytics.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
const requestSchema = z.object({
  countries: z.array(z.string()).max(250),
  purpose: z.string().nullable().optional(),
  timing: z.string().nullable().optional(),
  budget: z.string().nullable().optional(),
});
export const saveWelcomeQuiz = endpoint(
  { public: true },
  async ({ request, env, guest }) => {
    const answers = await payload(request, requestSchema);
    const countries = answers.countries;
    if (
      !Array.isArray(countries) ||
      countries.length > 250 ||
      new Set(countries).size !== countries.length ||
      countries.some(
        (code) => typeof code !== 'string' || !/^(?:[A-Z]{2}|unsure)$/.test(code),
      ) ||
      (countries.includes('unsure') && countries.length !== 1)
    )
      throw new HttpError(400, 'Choose a listed destination.');
    for (const { key, options } of quizSteps) {
      if (
        options &&
        answers[key as 'purpose' | 'timing' | 'budget'] != null &&
        !options.some(([id]) => id === answers[key as 'purpose' | 'timing' | 'budget'])
      ) {
        throw new HttpError(400, 'Choose one of the listed answers.');
      }
    }
    await rate(
      env,
      'welcome-quiz:' + (request.headers.get('CF-Connecting-IP') || 'local'),
      120,
      3600000,
    );
    const selected = countries.filter((code) => code !== 'unsure');
    if (selected.length) {
      const known = await database(env.DB)
        .select({
          n: sql<number>`count(DISTINCT ${schema.pathways.countryCode})`.as('n'),
        })
        .from(schema.pathways)
        .where(
          and(
            eq(schema.pathways.published, 1),
            eq(schema.pathways.archived, 0),
            inArray(schema.pathways.countryCode, selected),
          ),
        )
        .get();
      if (known?.n !== selected.length)
        throw new HttpError(400, 'Unknown destination.');
    }
    const digest = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode('welcome-quiz:' + guest.id),
    );
    const key = btoa(String.fromCharCode(...new Uint8Array(digest)));
    const values = {
      browserKey: key,
      purpose: answers.purpose ?? null,
      countries: JSON.stringify(countries),
      timing: answers.timing ?? null,
      budget: answers.budget ?? null,
    };
    await database(env.DB)
      .insert(welcomeResponses)
      .values(values)
      .onConflictDoUpdate({ target: welcomeResponses.browserKey, set: values });
    const response = json({ saved: true });
    if (guest.cookie) response.headers.set('Set-Cookie', guest.cookie);
    return response;
  },
);
