import {
  maxPassportSize,
  privateDocumentMetadata,
  readUpload,
} from '@/routes/api/documents/helpers/storage.ts';
import { HttpError, json } from '@/routes/api/shared/http.ts';
import { endpoint } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import { hasDocumentCapacity } from '@db/conditions.ts';
import * as schema from '@db/schema.ts';
import countries from '@shared/countries.json';
import { and, eq, exists, sql } from 'drizzle-orm';
export const uploadPassport = endpoint(
  { member: true },
  async ({ request, env, params, user }) => {
    const code = params.country ?? '';

    if (!countries.some((country) => country.code === code))
      throw new HttpError(400, 'Choose a listed issuing country.');

    const { name, mime, bytes } = await readUpload(
      request,
      env,
      user,
      maxPassportSize,
      'Choose a passport file up to 10 MB.',
    );
    const id = crypto.randomUUID();
    const key = user.id + '/' + id;
    const pending = await database(env.DB)
      .insert(schema.documents)
      .select(
        database(env.DB)
          .select({
            id: sql<string>`${id}`.as('id'),
            userId: sql<string>`${user.id}`.as('userId'),
            tag: sql<string>`${'passport'}`.as('tag'),
            planId: sql<string>`${schema.documents.planId.default ?? null}`.as(
              'planId',
            ),
            itemId: sql<string>`${'passport'}`.as('itemId'),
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
              hasDocumentCapacity(database(env.DB), user.id),
            ),
          ),
      )
      .run();
    if (!pending.meta.changes) throw new HttpError(409, 'Your document vault is full.');
    try {
      await env.DOCUMENTS.put(key, bytes, {
        httpMetadata: privateDocumentMetadata(mime),
      });
      const [linked] = await database(env.DB).batch([
        database(env.DB)
          .insert(schema.memberPassports)
          .values({ userId: user.id, countryCode: code, documentId: id })
          .onConflictDoUpdate({
            target: [schema.memberPassports.userId, schema.memberPassports.countryCode],
            set: { documentId: sql`excluded.document_id` },
            setWhere: sql`${schema.memberPassports.documentId} IS NULL`,
          }),
        database(env.DB)
          .update(schema.documents)
          .set({ status: 'ready' })
          .where(
            and(
              eq(schema.documents.id, id),
              exists(
                database(env.DB)
                  .select({ userId: schema.memberPassports.userId })
                  .from(schema.memberPassports)
                  .where(eq(schema.memberPassports.documentId, id)),
              ),
            ),
          ),
      ]);
      if (!linked.meta.changes)
        throw new HttpError(409, 'A copy is already saved for this passport.');
    } catch (error) {
      // A committed upload must survive a lost database response.
      const row = await database(env.DB)
        .select({ status: schema.documents.status })
        .from(schema.documents)
        .where(eq(schema.documents.id, id))
        .get();
      if (row?.status !== 'ready') {
        await env.DOCUMENTS.delete(key);
        await database(env.DB)
          .delete(schema.documents)
          .where(
            and(eq(schema.documents.id, id), eq(schema.documents.status, 'pending')),
          )
          .run();
        throw error;
      }
    }
    return json({ id }, 201);
  },
);
