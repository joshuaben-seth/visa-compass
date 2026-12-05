import { memberPhoto } from '@/routes/api/profile/helpers/profile-photos.ts';
import { endpoint } from '@/routes/api/shared/request.ts';

export const getProfilePhoto = endpoint({ member: true }, async ({ env, user }) => {
  return memberPhoto(env, user);
});
