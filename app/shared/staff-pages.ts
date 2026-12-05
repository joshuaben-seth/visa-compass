import { type Member } from './types.ts';

export const staffPages = [
  ['pathways', 'Pathways'],
  ['research', 'AI research'],
  ['users', 'Users'],
  ['statistics', 'User statistics'],
  ['validation', 'Validation'],
  ['support', 'Application support'],
  ['providers', 'Visa providers'],
  ['team', 'Team'],
  ['billing', 'Billing'],
  ['insights', 'Quiz insights'],
  ['actions', 'Action log'],
] as const;

export function canOpenPage(user: Member | null, page: string) {
  return (
    user?.role === 'admin' &&
    staffPages.some(([key]) => key === page) &&
    (Boolean(user.canManageTeam) || Boolean(user.staffPages?.includes(page)))
  );
}
