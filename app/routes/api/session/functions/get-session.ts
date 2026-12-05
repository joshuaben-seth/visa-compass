import { sessionResponse } from '@/routes/api/session/helpers/session-data.ts';
import { endpoint } from '@/routes/api/shared/request.ts';

export const getSession = endpoint({}, async ({ env, user, guest, subject }) => {
  return sessionResponse(env, user, guest, subject);
});
