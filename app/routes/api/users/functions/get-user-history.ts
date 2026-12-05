import { pageNumber, validate } from '@/routes/api/shared/index.ts';
import { endpoint } from '@/routes/api/shared/request.ts';
import {
  registeredUserDetails,
  userHistory,
} from '@/routes/api/users/helpers/directory.ts';

export const getUserHistory = endpoint(
  { admin: 'users' },
  async ({ env, url, params }) => {
    const page = validate(pageNumber, url.searchParams.get('page') ?? undefined);
    const identity = await registeredUserDetails(env, params.userId ?? '');
    const records = await userHistory(env, params.userId ?? '', params.section, page);
    return { identity, records: records.slice(0, 25), more: records.length > 25, page };
  },
);
