import { controller, type ControllerRoutes } from '@/routes/api/shared/index.ts';
import type { LoaderFunctionArgs } from 'react-router';
import {
  acceptAdministratorInvitation,
  completeGoogleSignIn,
  getAccountRecoveryOptions,
  signOut,
  startEmailSignIn,
  startGoogleSignIn,
  verifyAccountRecovery,
  verifyEmailCode,
} from './functions/index.ts';
const routes: ControllerRoutes = {
  '/api/auth/google': { GET: startGoogleSignIn },
  '/api/auth/google/callback': { GET: completeGoogleSignIn },
  '/api/auth/email/start': { POST: startEmailSignIn },
  '/api/auth/email/verify': { POST: verifyEmailCode },
  '/api/auth/legacy/options': { POST: getAccountRecoveryOptions },
  '/api/auth/legacy/verify': { POST: verifyAccountRecovery },
  '/api/auth/invitation': { POST: acceptAdministratorInvitation },
  '/api/auth/sign-out': { POST: signOut },
};
export function loader(args: LoaderFunctionArgs) {
  return controller(routes, args);
}
export const action = loader;
