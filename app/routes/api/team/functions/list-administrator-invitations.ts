import { endpoint } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import { staffInvites } from '@db/schema.ts';
import { desc, eq } from 'drizzle-orm';
import { requireTeamOwner } from '../helpers/administrators.ts';
export const listAdministratorInvitations = endpoint(
  { admin: 'team' },
  async ({ env, user }) => {
    requireTeamOwner(user);
    const invites = await database(env.DB)
      .select()
      .from(staffInvites)
      .where(eq(staffInvites.ownerIssued, 1))
      .orderBy(desc(staffInvites.createdAt))
      .limit(50)
      .all();
    return {
      emailEnabled: Boolean(env.RESEND_API_KEY && env.RESEND_FROM_EMAIL),
      invites: invites.map((invite) => ({
        id: invite.digest.slice(0, 16).replaceAll('/', '_'),
        email: invite.email,
        expires_at: invite.expiresAt,
        redeemed_by: invite.redeemedBy,
        revoked: invite.revoked,
        created_at: invite.createdAt,
        pages: JSON.parse(invite.pages) as string[],
      })),
    };
  },
);
