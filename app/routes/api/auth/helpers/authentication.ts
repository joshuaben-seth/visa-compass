import { milestone } from '@/routes/api/analytics/helpers/index.ts';
import { HttpError } from '@/routes/api/shared/http.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import { type Env } from '@workers/env.ts';
import { and, eq, gt, isNotNull, isNull, ne, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import { createRemoteJWKSet } from 'jose';
export const passkeyAccountsA = alias(schema.passkeyAccounts, 'a');
export const usersU = alias(schema.users, 'u');

export const encoder = new TextEncoder();

export const googleKeys = createRemoteJWKSet(
  new URL('https://www.googleapis.com/oauth2/v3/certs'),
);

export const sessionLifetime = 60 * 60 * 24 * 14;

export const challengeLifetime = 600;

export const isLocal = (url: URL) =>
  url.hostname === 'localhost' || url.hostname === '127.0.0.1';

export const cookieName = (url: URL) =>
  isLocal(url) ? 'vc_session' : '__Host-vc-session';

export const flowName = (url: URL) => (isLocal(url) ? 'vc_flow' : '__Host-vc-flow');

export const readCookie = (request: Request, name: string) =>
  request.headers
    .get('Cookie')
    ?.split(/;\s*/)
    .find((part) => part.startsWith(name + '='))
    ?.slice(name.length + 1);

export const cookie = (url: URL, name: string, value: string, age: number) =>
  `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${isLocal(url) ? '' : '; Secure'}`;

export const b64 = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');

export const unb64 = (value: string) =>
  Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), (char) =>
    char.charCodeAt(0),
  );

export const token = () => b64(crypto.getRandomValues(new Uint8Array(32)));

export const digest = async (value: string) =>
  b64(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value))));

export function authOrigin(env: Env, url: URL) {
  if (env.APP_ORIGIN === url.origin || (!env.APP_ORIGIN && isLocal(url))) return url;
  throw new HttpError(400, 'Open VisaCompass at its configured address to sign in.');
}

export async function storeChallenge(env: Env, kind: string, payload: unknown) {
  const nonce = token();
  await database(env.DB)
    .insert(schema.authChallenges)
    .values({
      digest: await digest(nonce),
      kind: kind,
      payload: JSON.stringify(payload),
      expiresAt: Date.now() + challengeLifetime * 1000,
    })
    .run();
  return nonce;
}

export async function consumeChallenge(
  request: Request,
  env: Env,
  url: URL,
  kind: string,
) {
  const nonce = readCookie(request, flowName(url));
  if (!nonce || nonce.length !== 43)
    throw new HttpError(400, 'This sign-in session expired. Start again.');
  const row = await database(env.DB)
    .delete(schema.authChallenges)
    .where(
      and(
        eq(schema.authChallenges.digest, await digest(nonce)),
        eq(schema.authChallenges.kind, kind),
        gt(schema.authChallenges.expiresAt, Date.now()),
      ),
    )
    .returning({ payload: schema.authChallenges.payload })
    .get();
  if (!row) throw new HttpError(400, 'This sign-in session expired. Start again.');
  return JSON.parse(row.payload);
}

export async function startSession(
  env: Env,
  url: URL,
  userId: string,
  response: Response,
  verifiedEmail: string | null = null,
) {
  const value = token();
  await database(env.DB)
    .insert(schema.sessions)
    .values({
      digest: await digest(value),
      userId: userId,
      expiresAt: Date.now() + sessionLifetime * 1000,
      verifiedEmail: verifiedEmail,
    })
    .run();
  response.headers.append(
    'Set-Cookie',
    cookie(url, cookieName(url), value, sessionLifetime),
  );
  response.headers.append('Set-Cookie', cookie(url, flowName(url), '', 0));
  return response;
}

export async function getUser(
  request: Request,
  env: Env,
  url: URL,
  includeReviewVersion = false,
) {
  const value = readCookie(request, cookieName(url));
  if (!value || value.length !== 43) return null;
  const row = await database(env.DB)
    .select({
      pages: schema.backofficeAdmins.pages,
      id: schema.users.id,
      name: schema.users.name,
      email: schema.users.email,
      free_application: schema.users.freeApplication,
      ...(includeReviewVersion ? { review_version: schema.users.reviewVersion } : {}),
      role: sql<
        'member' | 'admin'
      >`CASE WHEN ${schema.backofficeAdmins.id} IS NULL THEN 'member' ELSE 'admin' END`.as(
        'role',
      ),
      canManageTeam: sql<number>`coalesce(${schema.backofficeAdmins.owner},0)`.as(
        'canManageTeam',
      ),
      emailVerified:
        sql<number>`(${schema.sessions.verifiedEmail} IS NOT NULL AND ${schema.sessions.verifiedEmail}=lower(${schema.users.email}))`.as(
          'emailVerified',
        ),
    })
    .from(schema.users)
    .innerJoin(schema.sessions, eq(schema.sessions.userId, schema.users.id))
    .leftJoin(
      schema.backofficeAdmins,
      and(
        eq(schema.backofficeAdmins.email, schema.sessions.verifiedEmail),
        eq(schema.backofficeAdmins.email, schema.users.email),
      ),
    )
    .where(
      and(
        eq(schema.sessions.digest, await digest(value)),
        gt(schema.sessions.expiresAt, Date.now()),
        // Older Google sessions without mailbox verification must sign in again.
        or(isNull(schema.users.googleSub), isNotNull(schema.sessions.verifiedEmail)),
      ),
    )
    .get();
  if (!row) return null;
  const { pages, ...user } = row;
  return {
    ...user,
    review_version: user.review_version ?? undefined,
    staffPages: JSON.parse(pages || '[]') as string[],
  };
}

export function redirect(location: string) {
  return new Response(null, { status: 303, headers: { Location: location } });
}

export async function verifiedAccount(
  request: Request,
  env: Env,
  url: URL,
  email: string,
  name: string,
  sub: string | null = null,
) {
  const legacy = await getUser(request, env, url);
  if (legacy && !legacy.email) {
    const existing = await database(env.DB)
      .select({ id: schema.users.id, google_sub: schema.users.googleSub })
      .from(schema.users)
      .where(
        or(
          sql`(${schema.users.email}<>'' AND lower(${schema.users.email})=${email})`,
          sub ? eq(schema.users.googleSub, sub) : undefined,
        ),
      )
      .get();
    if (existing && existing.id !== legacy.id)
      throw new HttpError(409, 'That email belongs to another account.');
    await database(env.DB)
      .update(schema.users)
      .set({ email: email, googleSub: sub })
      .where(and(eq(schema.users.id, legacy.id), eq(schema.users.email, '')))
      .run();
  }
  const known =
    sub &&
    (await database(env.DB)
      .select({
        id: schema.users.id,
        email: schema.users.email,
      })
      .from(schema.users)
      .where(eq(schema.users.googleSub, sub))
      .get());
  if (known && known.email.toLowerCase() !== email)
    throw new HttpError(409, 'Verify your VisaCompass email using an email code.');
  if (known) return known.id;
  const id = crypto.randomUUID();
  await database(env.DB).batch([
    database(env.DB)
      .insert(schema.users)
      .values({ id: id, email: email, name: name, googleSub: sub })
      .onConflictDoNothing(),
    milestone(env, 'Account Created', id, id),
  ]);
  const user = await database(env.DB)
    .select({ id: schema.users.id, google_sub: schema.users.googleSub })
    .from(schema.users)
    .where(and(ne(schema.users.email, ''), sql`lower(${schema.users.email})=${email}`))
    .get();
  if (!user || (sub && user.google_sub && user.google_sub !== sub))
    throw new HttpError(409, 'Verify this email using an email code.');
  if (sub && !user.google_sub) {
    const link = await database(env.DB)
      .update(schema.users)
      .set({ googleSub: sub })
      .where(and(eq(schema.users.id, user.id), sql`${schema.users.googleSub} IS NULL`))
      .run();
    if (!link.meta.changes) throw new HttpError(409, 'Please sign in again.');
  }
  return user.id;
}

export const googleEnabled = (
  env: Env,
): env is Env & { GOOGLE_CLIENT_ID: string; GOOGLE_CLIENT_SECRET: string } =>
  Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
