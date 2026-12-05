import { HttpError, json } from '@/routes/api/shared/http.ts';
import { endpoint } from '@/routes/api/shared/index.ts';
import { quizSteps } from '@/routes/quiz/options.tsx';
import { welcomeResponses } from '@db/analytics.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
export const getQuizInsights = endpoint(
  { admin: 'insights' },
  async ({ env, user }) => {
    if (user?.role !== 'admin')
      throw new HttpError(user ? 403 : 401, 'Staff access required.');
    const db = database(env.DB);
    const responseRows = await db.select().from(welcomeResponses).all();
    const names = new Map(
      (await db.select().from(schema.countries).all()).map((country) => [
        country.code,
        country.name,
      ]),
    );
    const totals = quizSteps.map(({ key }) => {
      const counts = new Map<string, number>();
      for (const response of responseRows) {
        const values =
          key === 'countries'
            ? (JSON.parse(response.countries) as string[])
            : [response[key as 'purpose' | 'timing' | 'budget'] ?? 'skipped'];
        for (const raw of values.length ? values : ['skipped']) {
          const value = key === 'countries' ? (names.get(raw) ?? raw) : raw;
          counts.set(value, (counts.get(value) ?? 0) + 1);
        }
      }
      return [...counts].map(([value, n]) => ({ value, n })).sort((a, b) => b.n - a.n);
    });
    return json({ total: responseRows.length, totals });
  },
);
