import { HttpError, rate, readBytes, text } from '@/routes/api/shared/http.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import type { DocumentRecord } from '@shared/domain.ts';
import { type Member } from '@shared/types.ts';
import { type Env } from '@workers/env.ts';
import { and, asc, eq, lte, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import { checkImageSize } from './image-size.ts';
export const documentsD = alias(schema.documents, 'd');
export const plansPl = alias(schema.plans, 'pl');
export const pathwaysP = alias(schema.pathways, 'p');

export const maxSize = 999_999;
export const maxPassportSize = 10_000_000;

export const formats: Record<string, number[]> = {
  'application/pdf': [0x25, 0x50, 0x44, 0x46, 0x2d],
  'image/png': [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  'image/jpeg': [0xff, 0xd8, 0xff],
};

export const objectKey = (doc: Pick<DocumentRecord, 'user_id' | 'id'>) =>
  doc.user_id + '/' + doc.id;

export function privateDocumentMetadata(mime: string) {
  return {
    contentType: mime,
    contentDisposition: 'attachment',
    cacheControl: 'private, no-store',
  };
}

export async function readUpload(
  request: Request,
  env: Env,
  user: Member,
  limit: number,
  sizeMessage: string,
) {
  const mime = request.headers.get('Content-Type');
  if (!mime || !Object.hasOwn(formats, mime))
    throw new HttpError(415, 'Choose a PDF, PNG, or JPEG file.');
  if (Number(request.headers.get('Content-Length')) > limit)
    throw new HttpError(413, sizeMessage);
  let name;
  try {
    name = decodeURIComponent(request.headers.get('X-Filename') ?? '');
  } catch {
    throw new HttpError(400, 'The file name is invalid.');
  }
  name = text(name, 180, 'File name').replace(/[\x00-\x1f\x7f/\\]/g, '_');
  await rate(env, 'upload:' + user.id, 30, 60 * 60_000);
  const bytes = await readBytes(request, limit);
  if (!formats[mime].every((value, index) => bytes[index] === value))
    throw new HttpError(415, 'The file does not match its declared format.');
  checkImageSize(bytes, mime);
  return { name, mime, bytes };
}

export async function purgeDeletedObjects(env: Env) {
  const objects = await database(env.DB)
    .select({ object_key: schema.deletedDocumentObjects.objectKey })
    .from(schema.deletedDocumentObjects)
    .limit(100)
    .all();
  for (const { object_key } of objects) {
    await env.DOCUMENTS.delete(object_key);
    await database(env.DB)
      .delete(schema.deletedDocumentObjects)
      .where(eq(schema.deletedDocumentObjects.objectKey, object_key))
      .run();
  }
}

export async function cleanup(env: Env) {
  await purgeDeletedObjects(env);
  const stale = await database(env.DB)
    .select({ id: schema.documents.id, user_id: schema.documents.userId })
    .from(schema.documents)
    .where(
      and(
        sql`${schema.documents.status} IN ('pending','deleting')`,
        sql`(${schema.documents.status} = 'deleting' OR ${schema.documents.createdAt} < strftime('%Y-%m-%dT%H:%M:%fZ','now','-1 hour'))`,
      ),
    )
    .orderBy(asc(schema.documents.createdAt))
    .limit(100)
    .all();
  for (const doc of stale) {
    await env.DOCUMENTS.delete(objectKey(doc));
    await database(env.DB)
      .delete(schema.documents)
      .where(
        and(
          eq(schema.documents.id, doc.id),
          sql`${schema.documents.status} IN ('pending','deleting')`,
        ),
      )
      .run();
  }
  await database(env.DB).batch([
    database(env.DB)
      .delete(schema.sessions)
      .where(lte(schema.sessions.expiresAt, Date.now())),
    database(env.DB)
      .delete(schema.authChallenges)
      .where(lte(schema.authChallenges.expiresAt, Date.now())),
  ]);
}
