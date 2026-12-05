import { calculateProfileMatches } from '@/routes/api/profile/helpers/eligibility.ts';
import { endpoint } from '@/routes/api/shared/index.ts';
export const getProfileMatches = endpoint({ member: true }, async ({ env, user }) => {
  return calculateProfileMatches(env, user);
});
