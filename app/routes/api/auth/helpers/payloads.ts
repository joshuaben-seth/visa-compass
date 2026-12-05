import { z } from 'zod';
export const emailPayload = z.object({ email: z.email().trim().toLowerCase() });
export const emailCodePayload = z.object({ code: z.string().regex(/^\d{6}$/) });
export const recoveryOptionsPayload = z.object({ handle: z.string() });
export const invitationPayload = z.object({ token: z.string().max(64) });
