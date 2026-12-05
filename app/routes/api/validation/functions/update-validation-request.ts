import { endpoint, HttpError, payload } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import { validationRequests } from '@db/schema.ts';
import { and, eq, ne, notExists, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import { z } from 'zod';
export const updateValidationRequest = endpoint(
  { admin: 'validation' },
  async ({ request, env, params }) => {
    const input = await payload(
      request,
      z.object({
        state: z.enum(['resolved', 'dismissed', 'open', 'reviewing']),
        note: z.string().trim().max(600).default(''),
        reply: z.string().trim().max(600).default(''),
      }),
    );
    const state = input.state === 'reviewing' ? 'open' : input.state;
    const db = database(env.DB);
    const other = alias(validationRequests, 'other_request');
    const result = await db
      .update(validationRequests)
      .set({
        seen: sql`CASE WHEN ${validationRequests.state}<>${state} OR ${validationRequests.reply}<>${input.reply} THEN 0 ELSE ${validationRequests.seen} END`,
        closedAt: sql`CASE WHEN ${state}='open' THEN NULL WHEN ${validationRequests.state}=${state} AND ${validationRequests.reply}=${input.reply} THEN ${validationRequests.closedAt} ELSE strftime('%Y-%m-%dT%H:%M:%fZ','now') END`,
        state,
        reviewing: Number(input.state === 'reviewing'),
        staffNote: input.note,
        reply: input.reply,
      })
      .where(
        and(
          eq(validationRequests.id, params.id ?? ''),
          state === 'open'
            ? notExists(
                db
                  .select({ id: other.id })
                  .from(other)
                  .where(
                    and(
                      ne(other.id, validationRequests.id),
                      eq(other.pathwayId, validationRequests.pathwayId),
                      eq(other.userId, validationRequests.userId),
                      eq(other.state, 'open'),
                    ),
                  ),
              )
            : undefined,
        ),
      )
      .run();
    if (!result.meta.changes)
      throw new HttpError(
        409,
        'The request could not be updated. Check for a newer open request.',
      );
    return { success: true };
  },
);
