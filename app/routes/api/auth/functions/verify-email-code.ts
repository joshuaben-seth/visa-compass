import {
  authOrigin,
  digest,
  flowName,
  readCookie,
  startSession,
  verifiedAccount,
} from '@/routes/api/auth/helpers/authentication.ts';
import { emailCodePayload } from '@/routes/api/auth/helpers/payloads.ts';
import { HttpError, json, rate } from '@/routes/api/shared/http.ts';
import { endpoint, payload } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import { and, eq, gt, sql } from 'drizzle-orm';
export const verifyEmailCode = endpoint(
  { public: true },
  async ({ request, env, url }) => {
    authOrigin(env, url);
    await rate(
      env,
      'email-ip:verify:' +
        (await digest(request.headers.get('CF-Connecting-IP') ?? 'local')),
      40,
      600000,
    );

    const input = await payload(request, emailCodePayload);

    const nonce = readCookie(request, flowName(url));
    if (!nonce || !/^\d{6}$/.test(input.code))
      throw new HttpError(400, 'Enter the six-digit code from your email.');
    const key = await digest(nonce);
    await rate(env, 'email-verify:' + key, 6, 600_000);
    const row = await database(env.DB)
      .delete(schema.authChallenges)
      .where(
        and(
          eq(schema.authChallenges.digest, key),
          eq(schema.authChallenges.kind, 'verified-email'),
          gt(schema.authChallenges.expiresAt, Date.now()),
          sql`json_extract(${schema.authChallenges.payload},'$.hash')=${await digest(nonce + ':' + input.code)}`,
        ),
      )
      .returning({ payload: schema.authChallenges.payload })
      .get();
    if (!row) throw new HttpError(400, 'This code is incorrect or expired.');
    const { email } = JSON.parse(row.payload);
    return startSession(
      env,
      url,
      await verifiedAccount(request, env, url, email, email.split('@')[0]),
      json({ success: true }),
      email,
    );
  },
);
