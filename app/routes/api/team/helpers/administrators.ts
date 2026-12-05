import { emailAddress, HttpError } from '@/routes/api/shared/index.ts';
import { staffPages } from '@shared/staff-pages.ts';
import type { Member } from '@shared/types.ts';
import { z } from 'zod';
export const administratorPayload = z.object({
  email: emailAddress,
  pages: z.array(z.string()).default([]),
});
export const pageGrantsPayload = z.object({ pages: z.array(z.string()) });
export function selectedPages(value: unknown): string {
  if (
    !Array.isArray(value) ||
    value.some((page: unknown) => !staffPages.some(([key]) => page === key))
  )
    throw new HttpError(400, 'Choose valid backoffice pages.');
  return JSON.stringify([...new Set(value)]);
}
export function administratorId(value: string | undefined): number {
  if (!value || !/^\d+$/.test(value))
    throw new HttpError(404, 'Administrator not found.');
  return Number(value);
}
export function requireTeamOwner(user: Member): void {
  if (!user.canManageTeam)
    throw new HttpError(403, 'Only the owner can manage administrators.');
}
