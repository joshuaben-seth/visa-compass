import { authOrigin } from '@/routes/api/auth/helpers/authentication.ts';
import { inviteDigest } from '@/routes/api/auth/helpers/email.ts';
import { invitationPayload } from '@/routes/api/auth/helpers/payloads.ts';
import { HttpError, json, text } from '@/routes/api/shared/http.ts';
import { endpoint, payload } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import { and, eq, gt, sql } from 'drizzle-orm';
export const acceptAdministratorInvitation = endpoint(
  { member: true, policyExempt: true },
  async ({ request, env, url, user }) => {
    authOrigin(env, url);

    if (!user?.emailVerified)
      throw new HttpError(401, 'Verify your invited email to continue.');
    const input = await payload(request, invitationPayload);
    const key = await inviteDigest(text(input.token, 64, 'Invitation'));
    const now = Date.now();
    const [, redeemed] = await database(env.DB).batch([
      database(env.DB)
        .insert(schema.backofficeAdmins)
        .select(
          database(env.DB)
            .select({
              id: sql<number>`${schema.backofficeAdmins.id.default ?? null}`.as('id'),
              email: sql<string>`lower(${schema.staffInvites.email})`.as('email'),
              owner: sql<number>`${schema.backofficeAdmins.owner.default ?? null}`.as(
                'owner',
              ),
              pages: sql<string>`${schema.staffInvites.pages}`.as('pages'),
            })
            .from(schema.staffInvites)
            .where(
              and(
                eq(schema.staffInvites.digest, key),
                sql`lower(${schema.staffInvites.email})=${user.email}`,
                gt(schema.staffInvites.expiresAt, now),
                eq(schema.staffInvites.ownerIssued, 1),
                eq(schema.staffInvites.revoked, 0),
                sql`${schema.staffInvites.redeemedBy} IS NULL`,
              ),
            ),
        )
        .onConflictDoNothing(),
      database(env.DB)
        .update(schema.staffInvites)
        .set({ redeemedBy: user.id })
        .where(
          and(
            eq(schema.staffInvites.digest, key),
            sql`lower(${schema.staffInvites.email})=${user.email}`,
            gt(schema.staffInvites.expiresAt, now),
            eq(schema.staffInvites.ownerIssued, 1),
            eq(schema.staffInvites.revoked, 0),
            sql`${schema.staffInvites.redeemedBy} IS NULL`,
          ),
        ),
    ]);
    if (!redeemed.meta.changes)
      throw new HttpError(410, 'This invitation is unavailable for your account.');
    return json({ success: true });
  },
);
