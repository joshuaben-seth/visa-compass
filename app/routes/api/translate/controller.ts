import { controller, type ControllerRoutes } from '@/routes/api/shared/index.ts';
import { type LoaderFunctionArgs } from 'react-router';
import { translateText } from './functions/index.ts';

const routes: ControllerRoutes = {
  '/api/translate': { POST: translateText },
};

export function loader(args: LoaderFunctionArgs) {
  return controller(routes, args);
}

export const action = loader;
