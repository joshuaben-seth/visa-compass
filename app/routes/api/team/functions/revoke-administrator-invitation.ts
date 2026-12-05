import { endpoint, HttpError } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import { staffInvites } from '@db/schema.ts';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { requireTeamOwner } from '../helpers/administrators.ts';
export const revokeAdministratorInvitation = endpoint(
  { admin: 'team' },
  async ({ env, user, params }) => {
    requireTeamOwner(user);
    const result = await database(env.DB)
      .update(staffInvites)
      .set({ revoked: 1 })
      .where(
        and(
          eq(
            sql<string>`substr(${staffInvites.digest},1,16)`,
            (params.id ?? '').replaceAll('_', '/'),
          ),
          isNull(staffInvites.redeemedBy),
        ),
      )
      .run();
    if (!result.meta.changes)
      throw new HttpError(409, 'This invitation is no longer pending.');
    return { success: true };
  },
);
