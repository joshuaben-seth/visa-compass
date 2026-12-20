import { endpoint, json } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import { enabledCodes } from '@/routes/api/countries/helpers/enabled-codes.ts';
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
    if (row) {
      const enabled = await enabledCodes(env.DB);
      return json({
        purpose: row.purpose,
        countries: (JSON.parse(row.countries) as string[]).filter(
          (code) => code === 'unsure' || enabled.has(code),
        ),
        timing: row.timing,
        budget: row.budget,
      });
    }
  }
  return json(null);
});
