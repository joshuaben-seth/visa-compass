import { readPathwaySubmission } from '@/routes/api/pathways/helpers/catalogue.ts';
import { HttpError, json, text } from '@/routes/api/shared/http.ts';
import { endpoint, identifier } from '@/routes/api/shared/index.ts';
import { atomicBatch } from '@db/batch.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import { and, eq, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
export const updatePathway = endpoint(
  { admin: 'pathways' },
  async ({ request, env, params }) => {
    let { id, old, images, values, input } = await readPathwaySubmission(
      request,
      env,
      false,
      identifier(params.pathwayId, 'pathway'),
    );

    if (!old) throw new HttpError(404, 'Pathway not found.');
    const note = text(
      input.note ?? '',
      500,
      'Update note',
      Boolean(old.published || values.published),
    );
    const statements: BatchItem<'sqlite'>[] = [...images];
    if (note && (old.published || values.published)) {
      statements.push(
        database(env.DB)
          .insert(schema.pathwayUpdates)
          .select(
            database(env.DB)
              .select({
                id: sql<string>`${crypto.randomUUID()}`.as('id'),
                pathwayId: sql<string>`${schema.pathways.id}`.as('pathwayId'),
                revision: sql<number>`${schema.pathways.revision} + 1`.as('revision'),
                note: sql<string>`${note}`.as('note'),
                createdAt:
                  sql<string>`${schema.pathwayUpdates.createdAt.default ?? null}`.as(
                    'createdAt',
                  ),
              })
              .from(schema.pathways)
              .where(
                and(
                  eq(schema.pathways.id, id),
                  eq(schema.pathways.revision, old.revision),
                ),
              ),
          ),
      );
    }
    statements.push(
      database(env.DB)
        .update(schema.pathways)
        .set({
          ...values,
          publicationReview: null,
          editorOverride: schema.pathways.imported,
          revision: sql`${schema.pathways.revision}+1`,
        })
        .where(
          and(eq(schema.pathways.id, id), eq(schema.pathways.revision, old.revision)),
        ),
    );
    const results = await atomicBatch(database(env.DB), statements);
    if (!results.at(-1).meta.changes)
      throw new HttpError(409, 'This pathway has changed. Reload it before saving.');
    return json({ id });
  },
);
