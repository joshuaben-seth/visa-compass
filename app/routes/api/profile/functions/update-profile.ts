import { checkImageSize } from '@/routes/api/documents/helpers/image-size.ts';
import { identityPayload } from '@/routes/api/profile/helpers/payloads.ts';
import { storePhoto } from '@/routes/api/profile/helpers/profile-photos.ts';
import { HttpError, json, text } from '@/routes/api/shared/http.ts';
import { endpoint, payload } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import { users } from '@db/identity.ts';
import { eq } from 'drizzle-orm';
export const updateProfile = endpoint(
  { member: true },
  async ({ request, env, user }) => {
    const input = await payload(request, identityPayload, 400_000);
    const name = text(input.name, 80, 'Name');
    if (input.photo !== undefined) {
      if (typeof input.photo !== 'string')
        throw new HttpError(400, 'Choose a profile photo.');
      let bytes: Uint8Array;
      try {
        bytes = Uint8Array.from(atob(input.photo), (c) => c.charCodeAt(0));
      } catch {
        throw new HttpError(400, 'Choose a readable photo.');
      }
      if (
        bytes[0] !== 255 ||
        bytes[1] !== 216 ||
        bytes[2] !== 255 ||
        bytes.at(-2) !== 255 ||
        bytes.at(-1) !== 217
      )
        throw new HttpError(415, 'Choose a JPEG photo.');
      checkImageSize(bytes, 'image/jpeg');
      await storePhoto(env, user.id, 'upload', bytes, 'image/jpeg', name);
    } else
      await database(env.DB)
        .update(users)
        .set({ name, chosenName: 1 })
        .where(eq(users.id, user.id));
    return json({ saved: true });
  },
);
