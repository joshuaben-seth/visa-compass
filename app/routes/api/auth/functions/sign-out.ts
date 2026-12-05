import {
  authOrigin,
  cookie,
  cookieName,
  digest,
  readCookie,
} from '@/routes/api/auth/helpers/authentication.ts';
import { json } from '@/routes/api/shared/http.ts';
import { endpoint } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import { eq } from 'drizzle-orm';
export const signOut = endpoint(
  { policyExempt: true },
  async ({ request, env, url }) => {
    authOrigin(env, url);

    const value = readCookie(request, cookieName(url));
    if (value?.length === 43)
      await database(env.DB)
        .delete(schema.sessions)
        .where(eq(schema.sessions.digest, await digest(value)))
        .run();
    const response = json({ success: true });
    response.headers.set('Set-Cookie', cookie(url, cookieName(url), '', 0));
    return response;
  },
);
