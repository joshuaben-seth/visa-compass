import { endpoint, HttpError, payload } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import { backofficeAdmins } from '@db/schema.ts';
import { and, eq } from 'drizzle-orm';
import {
  administratorId,
  pageGrantsPayload,
  requireTeamOwner,
  selectedPages,
} from '../helpers/administrators.ts';
export const updateAdministrator = endpoint(
  { admin: 'team' },
  async ({ request, env, user, params }) => {
    requireTeamOwner(user);
    const { pages } = await payload(request, pageGrantsPayload);
    const result = await database(env.DB)
      .update(backofficeAdmins)
      .set({ pages: selectedPages(pages) })
      .where(
        and(
          eq(backofficeAdmins.id, administratorId(params.id)),
          eq(backofficeAdmins.owner, 0),
        ),
      )
      .run();
    if (!result.meta.changes)
      throw new HttpError(409, 'Choose a current delegated administrator.');
    return { saved: true };
  },
);
