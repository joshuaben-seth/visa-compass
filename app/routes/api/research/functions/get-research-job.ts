import { endpoint } from '@/routes/api/shared/index.ts';
export const getResearchJob = endpoint(
  { admin: 'research' },
  async ({ env, user, url }) => {
    return env.RESEARCH_JOBS.getByName(user.id).status(
      url.searchParams.get('received') ?? undefined,
    );
  },
);
