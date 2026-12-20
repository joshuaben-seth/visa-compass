import { milestone } from '@/routes/api/analytics/helpers/index.ts';
import { requireEditable } from '@/routes/api/billing/helpers/access.ts';
import {
  maxSize,
  objectKey,
  privateDocumentMetadata,
  readUpload,
} from '@/routes/api/documents/helpers/storage.ts';
import { ownerPlan } from '@/routes/api/plans/helpers/applications.ts';
import { HttpError, json } from '@/routes/api/shared/http.ts';
import { endpoint, identifier, payload } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import { hasDocumentCapacity, hasPlanRevision } from '@db/conditions.ts';
import * as schema from '@db/schema.ts';
import { validateTag } from '@shared/document-tags.ts';
import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
const requestSchema = z.object({ documentId: z.string() });
export const attachChecklistDocument = endpoint(
  { member: true },
  async ({ request, env, params, user }) => {
    const planId = identifier(params.planId);
    const itemId = params.itemId ?? '';

    const plan = await ownerPlan(env, user, planId);
    await requireEditable(env, user, planId);
    if (
      !plan.pathway.requirements.some((item) => item.id === itemId && item.document)
    ) {
      throw new HttpError(404, 'This checklist item does not accept files.');
    }
    if (request.headers.get('Content-Type') === 'application/json') {
      const { documentId } = await payload(request, requestSchema);
      if (typeof documentId !== 'string')
        throw new HttpError(400, 'Choose a saved file.');
      const result = await database(env.DB)
        .insert(schema.documentLinks)
        .select(
          database(env.DB)
            .select({
              planId: schema.plans.id,
              itemId: sql<string>`${itemId}`.as('itemId'),
              documentId: schema.documents.id,
            })
            .from(schema.plans)
            .innerJoin(
              schema.documents,
              eq(schema.documents.userId, schema.plans.userId),
            )
            .where(
              and(
                eq(schema.plans.id, planId),
                eq(schema.plans.userId, user.id),
                eq(schema.documents.id, documentId),
                eq(schema.documents.status, 'ready'),
                eq(
                  sql<number>`json_extract(${schema.plans.snapshot},'$.revision')`,
                  plan.pathway.revision,
                ),
              ),
            ),
        )
        .onConflictDoUpdate({
          target: [
            schema.documentLinks.planId,
            schema.documentLinks.itemId,
            schema.documentLinks.documentId,
          ],
          set: { documentId: sql`excluded.document_id` },
        })
        .run();
      if (!result.meta.changes)
        throw new HttpError(404, 'File or checklist step unavailable.');
      return json({ attached: true });
    }
    const tag = validateTag(request.headers.get('X-Document-Tag'));
    const { name, mime, bytes } = await readUpload(
      request,
      env,
      user,
      maxSize,
      'Choose a file under 1 MB.',
    );
    const id = crypto.randomUUID();
    const result = await database(env.DB)
      .insert(schema.documents)
      .select(
        database(env.DB)
          .select({
            id: sql<string>`${id}`.as('id'),
            userId: sql<string>`${user.id}`.as('userId'),
            tag: sql<string>`${tag}`.as('tag'),
            planId: sql<string>`${plan.id}`.as('planId'),
            itemId: sql<string>`${itemId}`.as('itemId'),
            name: sql<string>`${name}`.as('name'),
            mime: sql<string>`${mime}`.as('mime'),
            size: sql<number>`${bytes.length}`.as('size'),
            status: sql<string>`${schema.documents.status.default ?? null}`.as(
              'status',
            ),
            createdAt: sql<string>`${schema.documents.createdAt.default ?? null}`.as(
              'createdAt',
            ),
          })
          .from(schema.users)
          .where(
            and(
              eq(schema.users.id, user.id),
              and(
                hasDocumentCapacity(database(env.DB), user.id),
                hasPlanRevision(database(env.DB), plan.id, plan.pathway.revision),
              ),
            ),
          ),
      )
      .run();
    if (!result.meta.changes)
      throw new HttpError(
        409,
        'The vault is full or your checklist changed. Reload your plan and check your storage.',
      );
    const key = objectKey({ id, user_id: user.id });
    try {
      await env.DOCUMENTS.put(key, bytes, {
        httpMetadata: privateDocumentMetadata(mime),
      });
      const [saved] = await database(env.DB).batch([
        database(env.DB)
          .update(schema.documents)
          .set({ status: 'ready' })
          .where(
            and(
              eq(schema.documents.id, id),
              eq(schema.documents.planId, planId),
              eq(schema.documents.status, 'pending'),
            ),
          ),
        database(env.DB)
          .insert(schema.documentLinks)
          .select(
            database(env.DB)
              .select({
                planId: sql<string>`${schema.documents.planId}`.as('planId'),
                itemId: sql<string>`${schema.documents.itemId}`.as('itemId'),
                documentId: sql<string>`${schema.documents.id}`.as('documentId'),
              })
              .from(schema.documents)
              .where(
                and(eq(schema.documents.id, id), eq(schema.documents.status, 'ready')),
              ),
          ),
        milestone(env, 'First Preparation Step Completed', planId, user.id, {
          action: 'upload',
        }),
      ]);
      if (!saved.meta.changes)
        throw new HttpError(409, 'This application was removed during upload.');
    } catch (error) {
      try {
        const current = await database(env.DB)
          .select({ status: schema.documents.status })
          .from(schema.documents)
          .where(eq(schema.documents.id, id))
          .get();
        if (current?.status === 'ready') return json({ id }, 201);
        await env.DOCUMENTS.delete(key);
        await database(env.DB)
          .delete(schema.documents)
          .where(
            and(eq(schema.documents.id, id), eq(schema.documents.status, 'pending')),
          )
          .run();
      } catch {
        console.error('Upload cleanup deferred');
      }
      throw error;
    }
    return json({ id }, 201);
  },
);
