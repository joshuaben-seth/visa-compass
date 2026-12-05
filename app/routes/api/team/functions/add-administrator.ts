import { json } from '@/routes/api/shared/http.ts';
import { endpoint, HttpError, payload, text } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import { backofficeAdmins } from '@db/schema.ts';
import {
  administratorPayload,
  requireTeamOwner,
  selectedPages,
} from '../helpers/administrators.ts';
export const addAdministrator = endpoint(
  { admin: 'team' },
  async ({ request, env, user }) => {
    requireTeamOwner(user);
    const input = await payload(request, administratorPayload);
    const email = text(input.email, 254, 'Email address').toLowerCase();
    if (!/^[^\s@,<>]+@[^\s@,<>]+\.[^\s@,<>]+$/.test(email))
      throw new HttpError(400, 'Enter a valid email address.');
    const result = await database(env.DB)
      .insert(backofficeAdmins)
      .values({ email, pages: selectedPages(input.pages ?? []) })
      .onConflictDoNothing()
      .run();
    return json(
      { added: Boolean(result.meta.changes) },
      { status: result.meta.changes ? 201 : 200 },
    );
  },
);
