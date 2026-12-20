import {
  authOrigin,
  consumeChallenge,
  cookie,
  digest,
  flowName,
  googleEnabled,
  googleKeys,
  redirect,
  startSession,
  verifiedAccount,
} from '@/routes/api/auth/helpers/authentication.ts';
import { copyGooglePhoto } from '@/routes/api/profile/helpers/profile-photos.ts';
import { HttpError, rate } from '@/routes/api/shared/http.ts';
import { endpoint } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import { and, eq, sql } from 'drizzle-orm';
import { jwtVerify } from 'jose';
export const completeGoogleSignIn = endpoint(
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
      'google:callback:' +
        (await digest(request.headers.get('CF-Connecting-IP') ?? 'local')),
      30,
      600000,
    );
    try {
      const flow = await consumeChallenge(request, env, url, 'google');
      const code = url.searchParams.get('code');
      if (!code || url.searchParams.get('state') !== flow.state)
        throw new HttpError(400, 'Google sign-in did not complete. Start again.');
      const exchange = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        body: new URLSearchParams({
          code,
          client_id: env.GOOGLE_CLIENT_ID,
          client_secret: env.GOOGLE_CLIENT_SECRET,
          redirect_uri: url.origin + '/api/auth/google/callback',
          grant_type: 'authorization_code',
          code_verifier: flow.verifier,
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!exchange.ok)
        throw new HttpError(400, 'Google sign-in did not complete. Start again.');
      const { id_token: idToken } = await exchange.json<{ id_token: string }>();
      const result = await jwtVerify(idToken, googleKeys, {
        issuer: ['https://accounts.google.com', 'accounts.google.com'],
        audience: env.GOOGLE_CLIENT_ID,
        algorithms: ['RS256'],
        requiredClaims: ['exp', 'sub', 'iat', 'nonce'],
      }).catch((): null => null);
      const profile = result?.payload;
      if (
        !profile ||
        profile.nonce !== flow.nonce ||
        profile.email_verified !== true ||
        typeof profile.email !== 'string' ||
        (profile.azp && profile.azp !== env.GOOGLE_CLIENT_ID)
      ) {
        throw new HttpError(400, 'Google could not verify this account.');
      }
      const email = profile.email.toLowerCase();
      // Google's historical verification does not prove current ownership of an external mailbox.
      if (
        !email.endsWith('@gmail.com') &&
        !(typeof profile.hd === 'string' && profile.hd)
      )
        return new Response(null, {
          status: 303,
          headers: {
            Location: '/sign-in?auth=email-required',
            'Set-Cookie': cookie(url, flowName(url), '', 0),
          },
        });
      const fullName =
        (typeof profile.name === 'string' && profile.name.trim()) ||
        [profile.given_name, profile.family_name]
          .filter((v) => typeof v === 'string')
          .join(' ');
      const name = fullName.trim().slice(0, 80);
      const id = await verifiedAccount(request, env, url, email, name, profile.sub);
      await database(env.DB)
        .update(schema.users)
        .set({ name: name })
        .where(
          and(
            eq(schema.users.id, id),
            eq(schema.users.chosenName, 0),
            sql`${name} <> ''`,
          ),
        )
        .run();
      try {
        await copyGooglePhoto(env, id, profile.picture);
      } catch {
        console.warn('Google photo import deferred');
      }
      return startSession(env, url, id, redirect('/resume'), email);
    } catch (error) {
      if (!(error instanceof HttpError)) console.error('Google callback failed');
      const response = redirect('/sign-in?auth=google-failed');
      response.headers.set('Set-Cookie', cookie(url, flowName(url), '', 0));
      return response;
    }
  },
);
