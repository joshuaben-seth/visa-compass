import {
  authOrigin,
  challengeLifetime,
  cookie,
  digest,
  flowName,
  googleEnabled,
  redirect,
  storeChallenge,
  token,
} from '@/routes/api/auth/helpers/authentication.ts';
import { HttpError, rate } from '@/routes/api/shared/http.ts';
import { endpoint } from '@/routes/api/shared/index.ts';
export const startGoogleSignIn = endpoint(
  { public: true },
  async ({ request, env, url }) => {
    authOrigin(env, url);
    if (!googleEnabled(env))
      throw new HttpError(
        503,
        'Google sign-in is awaiting configuration. Use an email code.',
      );
    await rate(
      env,
      'google:start:' +
        (await digest(request.headers.get('CF-Connecting-IP') ?? 'local')),
      30,
      600000,
    );

    const verifier = token();
    const state = token();
    const nonce = token();
    const flow = await storeChallenge(env, 'google', { verifier, state, nonce });
    const params = new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID,
      redirect_uri: url.origin + '/api/auth/google/callback',
      response_type: 'code',
      scope: 'openid email profile',
      state,
      nonce,
      code_challenge: await digest(verifier),
      code_challenge_method: 'S256',
    });
    const response = redirect('https://accounts.google.com/o/oauth2/v2/auth?' + params);
    response.headers.set(
      'Set-Cookie',
      cookie(url, flowName(url), flow, challengeLifetime),
    );
    return response;
  },
);
