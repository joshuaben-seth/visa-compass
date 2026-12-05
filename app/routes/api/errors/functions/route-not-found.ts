import { HttpError } from '@/routes/api/shared/http.ts';
import { endpoint } from '@/routes/api/shared/request.ts';

export const routeNotFound = endpoint({ public: true }, async () => {
  throw new HttpError(404, 'This action was not found.');
});
