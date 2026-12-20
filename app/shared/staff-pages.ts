import { type Member } from './types.ts';

export const staffPages = [
  ['pathways', 'Pathways'],
  ['research', 'AI research'],
  ['users', 'Users'],
  ['statistics', 'User statistics'],
  ['validation', 'Pathway revalidation requests'],
  ['support', 'Document reviews and processing enquiries'],
  ['providers', 'Visa providers and filing prices'],
  ['team', 'Team'],
  ['billing', 'Pricing'],
  ['insights', 'Quiz insights'],
  ['actions', 'Action log'],
] as const;

export function canOpenPage(user: Member | null, page: string): boolean {
  if (page === 'review-pricing')
    return canOpenPage(user, 'billing') || canOpenPage(user, 'support');
  if (page === 'filing-pricing')
    return canOpenPage(user, 'billing') || canOpenPage(user, 'providers');
  return (
    user?.role === 'admin' &&
    staffPages.some(([key]) => key === page) &&
    (Boolean(user.canManageTeam) || Boolean(user.staffPages?.includes(page)))
  );
}
