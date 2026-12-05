import { notificationCount } from '@/routes/api/session/helpers/session-data.ts';
import { endpoint } from '@/routes/api/shared/index.ts';
export const getNotificationCount = endpoint({ member: true }, async ({ env, user }) =>
  notificationCount(env, user),
);
