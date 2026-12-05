import { controller, type ControllerRoutes } from '@/routes/api/shared/index.ts';
import type { LoaderFunctionArgs } from 'react-router';
import { getQuizInsights, saveWelcomeQuiz } from './functions/index.ts';
const routes: ControllerRoutes = {
  '/api/welcome-quiz': { POST: saveWelcomeQuiz },
  '/api/admin/welcome-quiz': { GET: getQuizInsights },
};
export function loader(args: LoaderFunctionArgs) {
  return controller(routes, args);
}
export const action = loader;
