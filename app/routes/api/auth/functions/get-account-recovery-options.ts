import {
  authOrigin,
  challengeLifetime,
  cookie,
  digest,
  flowName,
  passkeyAccountsA,
  storeChallenge,
  token,
  usersU,
} from '@/routes/api/auth/helpers/authentication.ts';
import { recoveryOptionsPayload } from '@/routes/api/auth/helpers/payloads.ts';
import { json, rate, text } from '@/routes/api/shared/http.ts';
import { endpoint, payload } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import { generateAuthenticationOptions } from '@simplewebauthn/server';
import { and, eq } from 'drizzle-orm';
export const getAccountRecoveryOptions = endpoint(
  { public: true },
  async ({ request, env, url }) => {
    authOrigin(env, url);
    await rate(
      env,
      'legacy:' + (await digest(request.headers.get('CF-Connecting-IP') ?? 'local')),
      20,
      600000,
    );

    const input = await payload(request, recoveryOptionsPayload);

    const handle = text(input.handle, 40, 'Existing username').toLowerCase();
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
      .where(and(eq(passkeyAccountsA.handle, handle), eq(usersU.email, '')))
      .get();
    const options = await generateAuthenticationOptions({
      rpID: url.hostname,
      userVerification: 'required',
      allowCredentials: [{ id: account?.credential_id ?? token() }],
    });
    const nonce = await storeChallenge(env, 'legacy', {
      handle,
      challenge: options.challenge,
    });
    const response = json(options);
    response.headers.set(
      'Set-Cookie',
      cookie(url, flowName(url), nonce, challengeLifetime),
    );
    return response;
  },
);
