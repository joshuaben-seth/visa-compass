import { route, type RouteConfig } from '@react-router/dev/routes';

export const apiRoutes = [
  route('health', 'routes/api/health/controller.ts', { id: 'api-health' }),
  route('countries', 'routes/api/countries/controller.ts', { id: 'api-countries' }),
  route('admin/countries', 'routes/api/countries/controller.ts', {
    id: 'api-admin-countries',
  }),
  route('session', 'routes/api/session/controller.ts', { id: 'api-session' }),
  route('translate', 'routes/api/translate/controller.ts', { id: 'api-translate' }),
  route('welcome-quiz', 'routes/api/quiz/controller.ts', { id: 'api-welcome-quiz' }),
  route('admin/welcome-quiz', 'routes/api/quiz/controller.ts', {
    id: 'api-admin-welcome-quiz',
  }),
  route('auth/:provider/:operation?', 'routes/api/auth/controller.ts', {
    id: 'api-auth',
  }),
  route('billing/:operation', 'routes/api/billing/controller.ts', {
    id: 'api-billing',
  }),
  route('admin/billing/:operation', 'routes/api/billing/controller.ts', {
    id: 'api-admin-billing',
  }),
  route('pathways/:pathwayId?/:operation?', 'routes/api/pathways/controller.ts', {
    id: 'api-pathways',
  }),
  route('admin/pathways/:pathwayId?/:operation?', 'routes/api/pathways/controller.ts', {
    id: 'api-admin-pathways',
  }),
  route('plans/:planId?/:operation?/:itemId?', 'routes/api/plans/controller.ts', {
    id: 'api-plans',
  }),
  route('documents/:documentId?', 'routes/api/documents/controller.ts', {
    id: 'api-documents',
  }),
  route('profile/:operation?/:country?', 'routes/api/profile/controller.ts', {
    id: 'api-profile',
  }),
  route('my-reviews/:reviewId?/:operation?', 'routes/api/reviews/controller.ts', {
    id: 'api-my-reviews',
  }),
  route('notifications/:operation', 'routes/api/notifications/controller.ts', {
    id: 'api-notifications',
  }),
  route('updates/:updateId?/:operation?', 'routes/api/updates/controller.ts', {
    id: 'api-updates',
  }),
  route('policies/:operation', 'routes/api/policies/controller.ts', {
    id: 'api-policies',
  }),
  route('webhooks/:provider', 'routes/api/webhooks/controller.ts', {
    id: 'api-webhooks',
  }),
  route('admin/users/:userId?/:section?', 'routes/api/users/controller.ts', {
    id: 'api-admin-users',
  }),
  route('admin/team/:id?', 'routes/api/team/controller.ts', { id: 'api-admin-team' }),
  route('admin/invites/:id?', 'routes/api/team/controller.ts', {
    id: 'api-admin-invites',
  }),
  route('admin/support/:section?/:id?/:file?', 'routes/api/support/controller.ts', {
    id: 'api-admin-support',
  }),
  route('admin/providers', 'routes/api/providers/controller.ts', {
    id: 'api-admin-providers',
  }),
  route('admin/providers/runs/:runId?', 'routes/api/providers/controller.ts', {
    id: 'api-admin-provider-runs',
  }),
  route('admin/research/:operation', 'routes/api/research/controller.ts', {
    id: 'api-admin-research',
  }),
  route('admin/statistics', 'routes/api/statistics/controller.ts', {
    id: 'api-admin-statistics',
  }),
  route('admin/validation/:id?', 'routes/api/validation/controller.ts', {
    id: 'api-admin-validation',
  }),
  route('admin/actions/:operation?', 'routes/api/actions/controller.ts', {
    id: 'api-admin-actions',
  }),
  route('*', 'routes/api/errors/controller.ts', { id: 'api-not-found' }),
] satisfies RouteConfig;
