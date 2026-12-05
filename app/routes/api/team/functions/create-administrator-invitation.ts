import { inviteDigest, sendInvite } from '@/routes/api/auth/helpers/email.ts';
import { json } from '@/routes/api/shared/http.ts';
import { endpoint, HttpError, payload, rate, text } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import { staffInvites } from '@db/schema.ts';
import {
  administratorPayload,
  requireTeamOwner,
  selectedPages,
} from '../helpers/administrators.ts';
export const createAdministratorInvitation = endpoint(
  { admin: 'team' },
  async ({ request, env, user, url }) => {
    requireTeamOwner(user);
    const input = await payload(request, administratorPayload);
    const email = text(input.email, 254, 'Email address').toLowerCase();
    if (!/^[^\s@,<>]+@[^\s@,<>]+\.[^\s@,<>]+$/.test(email))
      throw new HttpError(400, 'Enter a valid email address.');
    await rate(env, 'invite:' + user.id, 15, 60 * 60_000);
    const token = [...crypto.getRandomValues(new Uint8Array(32))]
      .map((n) => n.toString(16).padStart(2, '0'))
      .join('');
    await database(env.DB)
      .insert(staffInvites)
      .values({
        digest: await inviteDigest(token),
        email,
        sentBy: user.id,
        expiresAt: Date.now() + 48 * 3600_000,
        ownerIssued: 1,
        pages: selectedPages(input.pages ?? []),
      })
      .run();
    const link = (env.APP_ORIGIN || url.origin) + '/invite/' + token;
    const sent = await sendInvite(env, email, link, token.slice(0, 32)).catch(
      () => false,
    );
    return json({ sent, ...(!sent && { link }) }, { status: 201 });
  },
);
