import { HttpError } from '@/routes/api/shared/http.ts';
import { type Env } from '@workers/env.ts';

export async function sendCode(env: Env, email: string, code: string) {
  if (!env.RESEND_API_KEY || !env.RESEND_FROM_EMAIL)
    throw new HttpError(503, 'Email sign-in is awaiting configuration.');
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + env.RESEND_API_KEY,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: env.RESEND_FROM_EMAIL,
      to: [email],
      subject: 'Your VisaCompass sign-in code',
      text: 'Your code is ' + code + '. It expires in 10 minutes.',
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok)
    throw new HttpError(503, 'Email delivery is unavailable. Try again shortly.');
}

export async function sendInvite(
  env: Env,
  email: string,
  link: string,
  idempotencyKey: string,
) {
  if (!env.RESEND_API_KEY || !env.RESEND_FROM_EMAIL) return false;
  const result = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    signal: AbortSignal.timeout(10_000),
    headers: {
      Authorization: 'Bearer ' + env.RESEND_API_KEY,
      'Content-Type': 'application/json',
      'Idempotency-Key': 'staff-invite/' + idempotencyKey,
    },
    body: JSON.stringify({
      from: env.RESEND_FROM_EMAIL,
      to: [email],
      subject: 'Your VisaCompass backoffice invitation',
      text:
        'You have been invited to help maintain the VisaCompass directory. Use this link to sign in with the invited email address. The link expires in 48 hours and can be used once.\n\n' +
        link,
    }),
  });
  if (!result.ok) console.error('Resend invitation failed', { status: result.status });
  return result.ok;
}

export function encodeBytes(bytes: Uint8Array) {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x4000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x4000));
  }
  return btoa(binary);
}

export async function inviteDigest(token: string) {
  const raw = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return encodeBytes(new Uint8Array(raw));
}
