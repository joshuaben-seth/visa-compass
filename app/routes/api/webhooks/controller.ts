import { controller, type ControllerRoutes } from '@/routes/api/shared/index.ts';
import type { LoaderFunctionArgs } from 'react-router';
import { processBachsWebhook, processOpaigeWebhook } from './functions/index.ts';
const routes: ControllerRoutes = {
  '/api/webhooks/bachs': { POST: processBachsWebhook },
  '/api/webhooks/opaige': { POST: processOpaigeWebhook },
};
export function loader(args: LoaderFunctionArgs) {
  return controller(routes, args);
}
export const action = loader;
