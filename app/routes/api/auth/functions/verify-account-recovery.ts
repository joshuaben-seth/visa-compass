import {
  authOrigin,
  consumeChallenge,
  digest,
  passkeyAccountsA,
  startSession,
  unb64,
  usersU,
} from '@/routes/api/auth/helpers/authentication.ts';
import { HttpError, json, rate } from '@/routes/api/shared/http.ts';
import { endpoint, payload } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import { verifyAuthenticationResponse } from '@simplewebauthn/server';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
const requestSchema = z.object({
  id: z.string(),
  rawId: z.string(),
  type: z.literal('public-key'),
  response: z.object({
    clientDataJSON: z.string(),
    authenticatorData: z.string(),
    signature: z.string(),
    userHandle: z.string().optional(),
  }),
  clientExtensionResults: z.record(z.string(), z.unknown()).default({}),
  authenticatorAttachment: z.enum(['platform', 'cross-platform']).optional(),
});
export const verifyAccountRecovery = endpoint(
  { public: true },
  async ({ request, env, url }) => {
    authOrigin(env, url);
    await rate(
      env,
      'legacy:' + (await digest(request.headers.get('CF-Connecting-IP') ?? 'local')),
      20,
      600000,
    );

    const input = await payload(request, requestSchema);

    const flow = await consumeChallenge(request, env, url, 'legacy');
    const account = await database(env.DB)
      .select({
        handle: passkeyAccountsA.handle,
        user_id: passkeyAccountsA.userId,
        credential_id: passkeyAccountsA.credentialId,
        public_key: passkeyAccountsA.publicKey,
        counter: passkeyAccountsA.counter,
      })
      .from(passkeyAccountsA)
      .innerJoin(usersU, eq(usersU.id, passkeyAccountsA.userId))
      .where(and(eq(passkeyAccountsA.handle, flow.handle), eq(usersU.email, '')))
      .get();
    if (!account || input.id !== account.credential_id)
      throw new HttpError(401, 'Account recovery failed.');
    const result = await verifyAuthenticationResponse({
      response: input,
      expectedChallenge: flow.challenge,
      expectedOrigin: url.origin,
      expectedRPID: url.hostname,
      requireUserVerification: true,
      credential: {
        id: account.credential_id,
        publicKey: unb64(account.public_key),
        counter: account.counter,
      },
    }).catch((): null => null);
    if (!result?.verified) throw new HttpError(401, 'Account recovery failed.');
    const changed = await database(env.DB)
      .update(schema.passkeyAccounts)
      .set({ counter: result.authenticationInfo.newCounter })
      .where(
        and(
          eq(schema.passkeyAccounts.handle, flow.handle),
          eq(schema.passkeyAccounts.counter, account.counter),
        ),
      )
      .run();
    if (!changed.meta.changes) throw new HttpError(409, 'Please restart recovery.');
    return startSession(env, url, account.user_id, json({ success: true }));
  },
);
