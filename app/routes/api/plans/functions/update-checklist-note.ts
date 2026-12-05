import { requireEditable } from '@/routes/api/billing/helpers/access.ts';
import { ownerPlan, plansP } from '@/routes/api/plans/helpers/applications.ts';
import { notePayload } from '@/routes/api/plans/helpers/payloads.ts';
import { HttpError, json } from '@/routes/api/shared/http.ts';
import { endpoint, identifier, payload } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import { hasChecklistItem } from '@db/json.ts';
import * as schema from '@db/schema.ts';
import { and, eq, sql } from 'drizzle-orm';
export const updateChecklistNote = endpoint(
  { member: true },
  async ({ request, env, params, user }) => {
    const input = await payload(request, notePayload);
    const planId = identifier(params.planId);
    const itemId = params.itemId ?? '';
    const value = input.note;

    await ownerPlan(env, user, planId);
    await requireEditable(env, user, planId);
    if (typeof value !== 'string' || value.length > 4000)
      throw new HttpError(400, 'Use up to 4,000 characters for a note.');

    const result = await database(env.DB)
      .insert(schema.stepNotes)
      .select(
        database(env.DB)
          .select({
            planId: plansP.id,
            itemId: sql<string>`${itemId}`.as('itemId'),
            note: sql<string>`${value.trim()}`.as('note'),
          })
          .from(plansP)
          .where(
            and(
              eq(plansP.id, planId),
              eq(plansP.userId, user.id),
              hasChecklistItem(database(env.DB), planId, itemId),
            ),
          ),
      )
      .onConflictDoUpdate({
        target: [schema.stepNotes.planId, schema.stepNotes.itemId],
        set: { note: sql`excluded.note` },
      })
      .run();
    if (!result.meta.changes) throw new HttpError(404, 'Checklist step not found.');
    return json({ saved: true });
  },
);
