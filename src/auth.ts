import {milestone} from './analytics.ts';
import {copyGooglePhoto} from './profile-photos.ts';
import type { Env } from './env.ts';
import { generateAuthenticationOptions, verifyAuthenticationResponse } from '@simplewebauthn/server';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { inviteDigest, sendCode } from './integrations.ts';
import { body, first, HttpError, json, rate, text, write } from './http.ts';

const encoder = new TextEncoder();
const googleKeys = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));
const sessionLifetime = 60 * 60 * 24 * 14;
const challengeLifetime = 600;
const isLocal = url => url.hostname === 'localhost' || url.hostname === '127.0.0.1';
const cookieName = url => isLocal(url) ? 'vc_session' : '__Host-vc-session';
const flowName = url => isLocal(url) ? 'vc_flow' : '__Host-vc-flow';

const readCookie = (request, name) => request.headers.get('Cookie')?.split(/;\s*/).find(part => part.startsWith(name + '='))?.slice(name.length + 1);
const cookie = (url, name, value, age) => `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${isLocal(url) ? '' : '; Secure'}`;
const b64 = bytes => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
const unb64 = value => Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), char => char.charCodeAt(0));
const token = () => b64(crypto.getRandomValues(new Uint8Array(32)));
const digest = async value => b64(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value))));

function authOrigin(env: Env, url: URL) {
  if (env.APP_ORIGIN === url.origin || (!env.APP_ORIGIN && isLocal(url))) return url;
  throw new HttpError(400, 'Open VisaCompass at its configured address to sign in.');
}

async function storeChallenge(env: Env, kind: string, payload) {
  const nonce = token();
  await write(env.DB, 'INSERT INTO auth_challenges VALUES (?, ?, ?, ?)', await digest(nonce), kind, JSON.stringify(payload), Date.now() + challengeLifetime * 1000);
  return nonce;
}

async function consumeChallenge(request: Request, env: Env, url: URL, kind: string) {
  const nonce = readCookie(request, flowName(url));
  if (!nonce || nonce.length !== 43) throw new HttpError(400, 'This sign-in session expired. Start again.');
  const row = await first(env.DB, 'DELETE FROM auth_challenges WHERE digest = ? AND kind = ? AND expires_at > ? RETURNING payload', await digest(nonce), kind, Date.now());
  if (!row) throw new HttpError(400, 'This sign-in session expired. Start again.');
  return JSON.parse(row.payload);
}

async function startSession(env: Env, url: URL, userId: string, response: Response, verifiedEmail = null) {
  const value = token();
  await write(env.DB, 'INSERT INTO sessions(digest,user_id,expires_at,verified_email) VALUES (?,?,?,?)', await digest(value), userId, Date.now() + sessionLifetime * 1000, verifiedEmail);
  response.headers.append('Set-Cookie', cookie(url, cookieName(url), value, sessionLifetime));
  response.headers.append('Set-Cookie', cookie(url, flowName(url), '', 0));
  return response;
}

export async function getUser(request: Request, env: Env, url: URL, includeReviewVersion = false) {
  const value = readCookie(request, cookieName(url));
  if (!value || value.length !== 43) return null;
  const row = await first<import('./types.ts').Member & {pages:string}>(env.DB, `SELECT a.pages,u.id, u.name, u.email, u.free_application,
    ${includeReviewVersion ? "u.review_version," : ""}
    CASE WHEN a.id IS NULL THEN 'member' ELSE 'admin' END AS role, coalesce(a.owner,0) AS canManageTeam,
    (s.verified_email IS NOT NULL AND s.verified_email=lower(u.email)) AS emailVerified
    FROM users u JOIN sessions s ON s.user_id=u.id
    LEFT JOIN backoffice_admins a ON a.email=s.verified_email AND a.email=u.email
    WHERE s.digest = ? AND s.expires_at > ?`, await digest(value), Date.now());
  if (!row) return null;
  const {pages,...user} = row;
  return {...user,staffPages:JSON.parse(pages || '[]') as string[]};
}

function redirect(location: string) {
  return new Response(null, { status: 303, headers: { Location: location } });
}

// Existing passkey-only owners can prove ownership once to link a verified email.
async function legacyLogin(request: Request, env: Env, url: URL, step: string) {
  const input = await body(request);
  if (step === 'options') {
    const handle = text(input.handle, 40, 'Existing username').toLowerCase();
    const account = await first(env.DB, "SELECT a.* FROM passkey_accounts a JOIN users u ON u.id=a.user_id WHERE handle=? AND u.email=''", handle);
    const options = await generateAuthenticationOptions({rpID:url.hostname,userVerification:'required',allowCredentials:[{id:account?.credential_id ?? token()}]});
    const nonce = await storeChallenge(env,'legacy',{handle,challenge:options.challenge});
    const response = json(options);
    response.headers.set('Set-Cookie',cookie(url,flowName(url),nonce,challengeLifetime));
    return response;
  }
  const flow = await consumeChallenge(request,env,url,'legacy');
  const account = await first(env.DB,"SELECT a.* FROM passkey_accounts a JOIN users u ON u.id=a.user_id WHERE handle=? AND u.email=''",flow.handle);
  if (!account || input.id !== account.credential_id) throw new HttpError(401,'Account recovery failed.');
  const result = await verifyAuthenticationResponse({response:input,expectedChallenge:flow.challenge,expectedOrigin:url.origin,
    expectedRPID:url.hostname,requireUserVerification:true,credential:{id:account.credential_id,publicKey:unb64(account.public_key),counter:account.counter}}).catch(()=>null);
  if (!result?.verified) throw new HttpError(401,'Account recovery failed.');
  const changed = await write(env.DB,'UPDATE passkey_accounts SET counter=? WHERE handle=? AND counter=?',result.authenticationInfo.newCounter,flow.handle,account.counter);
  if (!changed.meta.changes) throw new HttpError(409,'Please restart recovery.');
  return startSession(env,url,account.user_id,json({success:true}));
}

async function verifiedAccount(request: Request,env: Env,url: URL,email: string,name: string,sub=null) {
  const legacy = await getUser(request,env,url);
  if (legacy && !legacy.email) {
    const existing = await first(env.DB,"SELECT id FROM users WHERE (email<>'' AND lower(email)=?) OR google_sub=?",email,sub);
    if (existing && existing.id !== legacy.id) throw new HttpError(409,'That email belongs to another account.');
    await write(env.DB,"UPDATE users SET email=?,google_sub=? WHERE id=? AND email=''",email,sub,legacy.id);
  }
  const known = sub && await first(env.DB,'SELECT id FROM users WHERE google_sub=?',sub);
  let user = known;
  if (!user) {
    const id = crypto.randomUUID();
    await env.DB.batch([
      env.DB.prepare('INSERT OR IGNORE INTO users(id,email,name,google_sub) VALUES (?,?,?,?)').bind(id,email,name,sub),
      milestone(env,'Account Created',id,id)
    ]);
    user = await first(env.DB,"SELECT id,google_sub FROM users WHERE email<>'' AND lower(email)=?",email);
    if (!user || (sub && user.google_sub && user.google_sub !== sub)) throw new HttpError(409,'Verify this email using an email code.');
    if (sub && !user.google_sub) {
      const link = await write(env.DB,'UPDATE users SET google_sub=? WHERE id=? AND google_sub IS NULL',sub,user.id);
      if (!link.meta.changes) throw new HttpError(409,'Please sign in again.');
    }
  }
  return user.id;
}

async function emailAuth(request: Request,env: Env,url: URL,step: string) {
  const input = await body(request);
  if (step === 'start') {
    const email = text(input.email,254,'Email').toLowerCase();
    if (!/^[^\s@,<>]+@[^\s@,<>]+\.[^\s@,<>]+$/.test(email)) throw new HttpError(400,'Enter a valid email address.');
    await rate(env,'email-send:'+await digest(email),5,600_000);
    const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6,'0');
    const nonce = token();
    const hash = await digest(nonce + ':' + code);
    await write(env.DB,'INSERT INTO auth_challenges VALUES (?,?,?,?)',await digest(nonce),'verified-email',JSON.stringify({email,hash}),Date.now()+600_000);
    await sendCode(env,email,code);
    const response = json({sent:true});
    response.headers.set('Set-Cookie',cookie(url,flowName(url),nonce,600));
    return response;
  }
  const nonce = readCookie(request,flowName(url));
  if (!nonce || !/^\d{6}$/.test(input.code)) throw new HttpError(400,'Enter the six-digit code from your email.');
  const key = await digest(nonce);
  await rate(env,'email-verify:'+key,6,600_000);
  const row = await first(env.DB,`DELETE FROM auth_challenges WHERE digest=? AND kind='verified-email' AND expires_at>?
    AND json_extract(payload,'$.hash')=? RETURNING payload`,key,Date.now(),await digest(nonce+':'+input.code));
  if (!row) throw new HttpError(400,'This code is incorrect or expired.');
  const {email} = JSON.parse(row.payload);
  return startSession(env,url,await verifiedAccount(request,env,url,email,email.split('@')[0]),json({success:true}),email);
}

async function googleStart(env: Env, url: URL) {
  const verifier = token();
  const state = token();
  const nonce = token();
  const flow = await storeChallenge(env, 'google', { verifier, state, nonce });
  const params = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID, redirect_uri: url.origin + '/api/auth/google/callback',
    response_type: 'code', scope: 'openid email profile', state, nonce,
    code_challenge: await digest(verifier), code_challenge_method: 'S256'
  });
  const response = redirect('https://accounts.google.com/o/oauth2/v2/auth?' + params);
  response.headers.set('Set-Cookie', cookie(url, flowName(url), flow, challengeLifetime));
  return response;
}

async function googleCallback(request: Request, env: Env, url: URL) {
  const flow = await consumeChallenge(request, env, url, 'google');
  const code = url.searchParams.get('code');
  if (!code || url.searchParams.get('state') !== flow.state) throw new HttpError(400, 'Google sign-in did not complete. Start again.');
  const exchange = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({
      code, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: url.origin + '/api/auth/google/callback', grant_type: 'authorization_code', code_verifier: flow.verifier
    }),
    signal: AbortSignal.timeout(10_000)
  });
  if (!exchange.ok) throw new HttpError(400, 'Google sign-in did not complete. Start again.');
  const { id_token: idToken } = await exchange.json<{id_token:string}>();
  const result = await jwtVerify(idToken, googleKeys, {
    issuer: ['https://accounts.google.com', 'accounts.google.com'], audience: env.GOOGLE_CLIENT_ID,
    algorithms: ['RS256'], requiredClaims: ['exp', 'sub', 'iat', 'nonce']
  }).catch(() => null);
  const profile = result?.payload;
  if (!profile || profile.nonce !== flow.nonce || profile.email_verified !== true || typeof profile.email !== 'string' ||
    (profile.azp && profile.azp !== env.GOOGLE_CLIENT_ID)) {
    throw new HttpError(400, 'Google could not verify this account.');
  }
  const email = profile.email.toLowerCase();
  const fullName = typeof profile.name === 'string' && profile.name.trim() || [profile.given_name,profile.family_name].filter(v=>typeof v==='string').join(' ');
  const name = fullName.trim().slice(0,80);
  const id = await verifiedAccount(request,env,url,email,name,profile.sub);
  await write(env.DB,`UPDATE users SET name=?1 WHERE id=?2 AND chosen_name=0 AND ?1<>''`,name,id);
  try { await copyGooglePhoto(env,id,profile.picture); }
  catch { console.warn('Google photo import deferred'); }
  const authoritativeEmail = email.endsWith('@gmail.com') || Boolean(profile.hd);
  return startSession(env,url,id,redirect('/#/resume'),authoritativeEmail ? email : null);
}

export const googleEnabled = env => Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);

export async function auth(request: Request, env: Env, url: URL) {
  authOrigin(env, url);
  const route = request.method + ' ' + url.pathname;
  if (route === 'POST /api/auth/sign-out') {
    const value = readCookie(request, cookieName(url));
    if (value?.length === 43) await write(env.DB, 'DELETE FROM sessions WHERE digest = ?', await digest(value));
    const response = json({ success: true });
    response.headers.set('Set-Cookie', cookie(url, cookieName(url), '', 0));
    return response;
  }
  const ip = request.headers.get('CF-Connecting-IP') ?? 'local';
  const email = route.match(/^POST \/api\/auth\/email\/(start|verify)$/);
  if (email) {
    await rate(env,'email-ip:'+email[1]+':'+await digest(ip),40,600_000);
    return emailAuth(request,env,url,email[1]);
  }
  const legacy = route.match(/^POST \/api\/auth\/legacy\/(options|verify)$/);
  if (legacy) {
    await rate(env,'legacy:'+await digest(ip),20,600_000);
    return legacyLogin(request,env,url,legacy[1]);
  }
  if (route === 'POST /api/auth/invitation') {
    const user = await getUser(request,env,url);
    if (!user?.emailVerified) throw new HttpError(401,'Verify your invited email to continue.');
    const input = await body(request);
    const key = await inviteDigest(text(input.token,64,'Invitation'));
    const now = Date.now();
    const eligible = 'digest=? AND lower(email)=? AND expires_at>? AND owner_issued=1 AND revoked=0 AND redeemed_by IS NULL';
    const [,redeemed] = await env.DB.batch([
      env.DB.prepare(`INSERT OR IGNORE INTO backoffice_admins(email,pages) SELECT lower(email),pages FROM staff_invites WHERE ${eligible}`).bind(key,user.email,now),
      env.DB.prepare(`UPDATE staff_invites SET redeemed_by=? WHERE ${eligible}`).bind(user.id,key,user.email,now)
    ]);
    if (!redeemed.meta.changes) throw new HttpError(410,'This invitation is unavailable for your account.');
    return json({success:true});
  }
  if (['GET /api/auth/google', 'GET /api/auth/google/callback'].includes(route)) {
    if (!googleEnabled(env)) throw new HttpError(503, 'Google sign-in is awaiting configuration. Use an email code.');
    await rate(env, 'google:' + (route.endsWith('/callback') ? 'callback:' : 'start:') + await digest(ip), 30, 10 * 60_000);
    if (route.endsWith('/callback')) {
      try {
        return await googleCallback(request, env, url);
      } catch (error) {
        if (!(error instanceof HttpError)) console.error('Google callback failed');
        const response = redirect('/?auth=google-failed#/sign-in');
        response.headers.set('Set-Cookie', cookie(url, flowName(url), '', 0));
        return response;
      }
    }
    return googleStart(env, url);
  }
  throw new HttpError(404, 'Sign-in route not found.');
}
