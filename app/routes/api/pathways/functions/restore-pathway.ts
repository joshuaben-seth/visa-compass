import { changePathwayArchive } from '@/routes/api/pathways/helpers/catalogue.ts';
import { json } from '@/routes/api/shared/http.ts';
import { endpoint, identifier } from '@/routes/api/shared/index.ts';
export const restorePathway = endpoint(
  { admin: 'pathways' },
  async ({ env, params }) => {
    await changePathwayArchive(env, identifier(params.pathwayId, 'pathway'), 0);
    return json({ success: true });
  },
);
