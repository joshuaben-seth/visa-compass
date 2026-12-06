import { controller, type ControllerRoutes } from '@/routes/api/shared/index.ts';
import type { LoaderFunctionArgs } from 'react-router';
import {
  getQuizInsights,
  getQuizPreferences,
  saveWelcomeQuiz,
} from './functions/index.ts';
const routes: ControllerRoutes = {
  '/api/welcome-quiz': { GET: getQuizPreferences, POST: saveWelcomeQuiz },
  '/api/admin/welcome-quiz': { GET: getQuizInsights },
};
export function loader(args: LoaderFunctionArgs) {
  return controller(routes, args);
}
export const action = loader;
