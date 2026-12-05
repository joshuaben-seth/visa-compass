import { HttpError, json, text } from '@/routes/api/shared/http.ts';
import { endpoint, payload } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
const requestSchema = z.object({ reply: z.string().trim().min(1).max(2000) });
export const replyToEnquiry = endpoint(
  { admin: 'support' },
  async ({ request, env, params }) => {
    const id = params.planId ?? '';

    const reply = text((await payload(request, requestSchema)).reply, 2000, 'Reply');
    const result = await database(env.DB)
      .update(schema.processingEnquiries)
      .set({ reply: reply })
      .where(eq(schema.processingEnquiries.planId, id))
      .run();
    if (!result.meta.changes) throw new HttpError(404, 'Enquiry unavailable.');
    return json({ saved: true });
  },
);
