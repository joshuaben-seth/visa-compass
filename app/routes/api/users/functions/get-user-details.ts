import { endpoint } from '@/routes/api/shared/index.ts';
import { registeredUserDetails } from '../helpers/directory.ts';
export const getUserDetails = endpoint({ admin: 'users' }, async ({ env, params }) => ({
  identity: await registeredUserDetails(env, params.userId ?? ''),
  records: [] as Record<string, string | number | null>[],
  more: false,
  page: 1,
}));
