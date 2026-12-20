import { endpoint, payload } from '@/routes/api/shared/index.ts';
import { json } from '@/routes/api/shared/http.ts';
import { changePathwaysArchive } from '../helpers/catalogue.ts';
import { pathwaySelectionPayload } from '../helpers/payloads.ts';

export const archivePathways = endpoint(
  { admin: 'pathways' },
  async ({ request, env }) => {
    const { ids } = await payload(request, pathwaySelectionPayload);
    const archived = await changePathwaysArchive(env, ids, 1);
    return json({ archived });
  },
);
