import { json } from '@/routes/api/shared/http.ts';
import { endpoint, HttpError, payload, rate } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import { pathways, validationRequests } from '@db/schema.ts';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
export const requestPathwayValidation = endpoint(
  { member: true },
  async ({ request, env, user, params }) => {
    const id = params.pathwayId ?? '';
    const db = database(env.DB);
    const exists = await db
      .select({ id: pathways.id })
      .from(pathways)
      .where(
        and(eq(pathways.id, id), eq(pathways.published, 1), eq(pathways.archived, 0)),
      )
      .get();
    if (!exists) throw new HttpError(404, 'Pathway not found.');
    const input = await payload(
      request,
      z.object({ reason: z.string().trim().max(600).default('') }),
    );
    await rate(env, 'requests:' + user.id, 10, 24 * 60 * 60_000);
    const result = await db
      .insert(validationRequests)
      .values({
        id: crypto.randomUUID(),
        pathwayId: id,
        userId: user.id,
        reason: input.reason,
      })
      .onConflictDoNothing()
      .run();
    return json(
      { created: Boolean(result.meta.changes) },
      { status: result.meta.changes ? 201 : 200 },
    );
  },
);
