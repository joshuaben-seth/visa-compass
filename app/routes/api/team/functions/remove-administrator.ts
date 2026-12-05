import { endpoint, HttpError } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import { backofficeAdmins, staffInvites } from '@db/schema.ts';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { administratorId, requireTeamOwner } from '../helpers/administrators.ts';
export const removeAdministrator = endpoint(
  { admin: 'team' },
  async ({ env, user, params }) => {
    requireTeamOwner(user);
    const db = database(env.DB);
    const delegated = db
      .select({ email: backofficeAdmins.email })
      .from(backofficeAdmins)
      .where(
        and(
          eq(backofficeAdmins.id, administratorId(params.id)),
          eq(backofficeAdmins.owner, 0),
        ),
      );
    const [, removed] = await db.batch([
      db
        .update(staffInvites)
        .set({ revoked: 1 })
        .where(inArray(sql<string>`lower(${staffInvites.email})`, delegated)),
      db
        .delete(backofficeAdmins)
        .where(
          and(
            eq(backofficeAdmins.id, administratorId(params.id)),
            eq(backofficeAdmins.owner, 0),
          ),
        ),
    ]);
    if (!removed.meta.changes)
      throw new HttpError(409, 'Only a delegated administrator can be removed.');
    return { removed: true };
  },
);
