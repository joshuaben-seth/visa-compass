import { endpoint, HttpError, payload } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import { staffInvites } from '@db/schema.ts';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import {
  pageGrantsPayload,
  requireTeamOwner,
  selectedPages,
} from '../helpers/administrators.ts';
export const updateAdministratorInvitation = endpoint(
  { admin: 'team' },
  async ({ request, env, user, params }) => {
    requireTeamOwner(user);
    const { pages } = await payload(request, pageGrantsPayload);
    const result = await database(env.DB)
      .update(staffInvites)
      .set({ pages: selectedPages(pages) })
      .where(
        and(
          eq(
            sql<string>`substr(${staffInvites.digest},1,16)`,
            (params.id ?? '').replaceAll('_', '/'),
          ),
          eq(staffInvites.ownerIssued, 1),
          eq(staffInvites.revoked, 0),
          isNull(staffInvites.redeemedBy),
          gt(staffInvites.expiresAt, Date.now()),
        ),
      )
      .run();
    if (!result.meta.changes)
      throw new HttpError(409, 'This invitation is no longer pending.');
    return { saved: true };
  },
);
