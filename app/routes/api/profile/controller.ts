import { controller, type ControllerRoutes } from '@/routes/api/shared/index.ts';
import type { LoaderFunctionArgs } from 'react-router';
import {
  getProfile,
  getProfileMatches,
  getProfilePhoto,
  removePassport,
  updateProfile,
  updateProfileMatches,
  uploadPassport,
} from './functions/index.ts';
const routes: ControllerRoutes = {
  '/api/profile': { GET: getProfile, PATCH: updateProfile },
  '/api/profile/photo': { GET: getProfilePhoto },
  '/api/profile/matches': { GET: getProfileMatches, PUT: updateProfileMatches },
  '/api/profile/passports/:country': { PUT: uploadPassport, DELETE: removePassport },
};
export function loader(args: LoaderFunctionArgs) {
  return controller(routes, args);
}
export const action = loader;
