import { memberPhoto } from '@/routes/api/profile/helpers/profile-photos.ts';
import { endpoint } from '@/routes/api/shared/index.ts';
export const getUserPhoto = endpoint({ admin: 'users' }, async ({ env, params }) =>
  memberPhoto(env, { id: params.userId ?? '' }),
);
