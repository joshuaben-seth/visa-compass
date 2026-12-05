import { json } from '@/routes/api/shared/http.ts';
import { endpoint } from '@/routes/api/shared/request.ts';
import { database } from '@db/client.ts';
import { pathways } from '@db/pathways.ts';

export const checkHealth = endpoint({ public: true }, async ({ env }) => {
  await database(env.DB).select({ id: pathways.id }).from(pathways).limit(1).get();
  return json({ ok: true });
});
