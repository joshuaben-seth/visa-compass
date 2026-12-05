import {
  authOrigin,
  cookie,
  digest,
  flowName,
  token,
} from '@/routes/api/auth/helpers/authentication.ts';
import { sendCode } from '@/routes/api/auth/helpers/email.ts';
import { emailPayload } from '@/routes/api/auth/helpers/payloads.ts';
import { HttpError, json, rate, text } from '@/routes/api/shared/http.ts';
import { endpoint, payload } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
export const startEmailSignIn = endpoint(
  { public: true },
  async ({ request, env, url }) => {
    authOrigin(env, url);
    await rate(
      env,
      'email-ip:start:' +
        (await digest(request.headers.get('CF-Connecting-IP') ?? 'local')),
      40,
      600000,
    );

    const input = await payload(request, emailPayload);

    const email = text(input.email, 254, 'Email').toLowerCase();
    if (!/^[^\s@,<>]+@[^\s@,<>]+\.[^\s@,<>]+$/.test(email))
      throw new HttpError(400, 'Enter a valid email address.');
    await rate(env, 'email-send:' + (await digest(email)), 5, 600_000);
    const code = String(
      crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000,
    ).padStart(6, '0');
    const nonce = token();
    const hash = await digest(nonce + ':' + code);
    await database(env.DB)
      .insert(schema.authChallenges)
      .values({
        digest: await digest(nonce),
        kind: 'verified-email',
        payload: JSON.stringify({ email, hash }),
        expiresAt: Date.now() + 600_000,
      })
      .run();
    await sendCode(env, email, code);
    const response = json({ sent: true });
    response.headers.set('Set-Cookie', cookie(url, flowName(url), nonce, 600));
    return response;
  },
);
