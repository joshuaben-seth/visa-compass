import { endpoint, json } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import { welcomeResponses } from '@db/analytics.ts';
import { eq } from 'drizzle-orm';
import { preferenceKey } from '../helpers/preference-key.ts';

export const getQuizPreferences = endpoint({}, async ({ env, user, guest }) => {
  const identities = user ? ['member:' + user.id, guest.id] : [guest.id];
  for (const identity of identities) {
    const row = await database(env.DB)
      .select()
      .from(welcomeResponses)
      .where(eq(welcomeResponses.browserKey, await preferenceKey(identity)))
      .get();
    if (row)
      return json({
        purpose: row.purpose,
        countries: JSON.parse(row.countries) as string[],
        timing: row.timing,
        budget: row.budget,
      });
  }
  return json(null);
});
