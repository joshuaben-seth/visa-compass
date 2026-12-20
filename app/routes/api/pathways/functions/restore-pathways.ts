import { endpoint, payload } from '@/routes/api/shared/index.ts';
import { json } from '@/routes/api/shared/http.ts';
import { changePathwaysArchive } from '../helpers/catalogue.ts';
import { pathwaySelectionPayload } from '../helpers/payloads.ts';

export const restorePathways = endpoint(
  { admin: 'pathways' },
  async ({ request, env }) => {
    const { ids } = await payload(request, pathwaySelectionPayload);
    const restored = await changePathwaysArchive(env, ids, 0);
    return json({ restored });
  },
);
