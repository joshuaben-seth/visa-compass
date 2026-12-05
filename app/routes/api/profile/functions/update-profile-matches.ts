import {
  calculateProfileMatches,
  profileAnswers,
} from '@/routes/api/profile/helpers/eligibility.ts';
import { matchingPayload } from '@/routes/api/profile/helpers/payloads.ts';
import { endpoint, payload } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import { eligibilityProfiles } from '@db/schema.ts';
import { sql } from 'drizzle-orm';
export const updateProfileMatches = endpoint(
  { member: true },
  async ({ request, env, user }) => {
    const input = await payload(request, matchingPayload);
    await database(env.DB)
      .insert(eligibilityProfiles)
      .values({ userId: user.id, answers: JSON.stringify(profileAnswers(input)) })
      .onConflictDoUpdate({
        target: eligibilityProfiles.userId,
        set: { answers: sql`excluded.answers` },
      })
      .run();
    return calculateProfileMatches(env, user);
  },
);
