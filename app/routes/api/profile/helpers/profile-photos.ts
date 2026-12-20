import { HttpError, readBytes } from '@/routes/api/shared/http.ts';
import { atomicBatch } from '@db/batch.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import { type Env } from '@workers/env.ts';
import { and, eq, exists, lt, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';

type Source = 'upload' | 'google';

// Only this module resolves private avatar keys. The browser receives a session-scoped URL.
export async function storePhoto(
  env: Env,
  userId: string,
  source: Source,
  bytes: Uint8Array,
  mime: string,
  name?: string,
) {
  const key = 'profile-photos/' + userId + '/' + crypto.randomUUID();
  await database(env.DB)
    .insert(schema.pendingAvatarObjects)
    .values({ objectKey: key, createdAt: Date.now() })
    .run();
  await env.DOCUMENTS.put(key, bytes, {
    httpMetadata: { contentType: mime, cacheControl: 'private, no-store' },
  });
  // Switch the active photo only after R2 has accepted the entire file.
  const statements: BatchItem<'sqlite'>[] = [
    database(env.DB)
      .insert(schema.deletedDocumentObjects)
      .select(
        database(env.DB)
          .select({ objectKey: schema.memberAvatars.objectKey })
          .from(schema.memberAvatars)
          .where(
            and(
              eq(schema.memberAvatars.userId, userId),
              name !== undefined
                ? undefined
                : eq(schema.memberAvatars.source, 'google'),
            ),
          ),
      )
      .onConflictDoNothing(),
    database(env.DB)
      .insert(schema.memberAvatars)
      .values({ userId, objectKey: key, source })
      .onConflictDoUpdate({
        target: schema.memberAvatars.userId,
        set: { objectKey: key, source },
        setWhere:
          name !== undefined ? undefined : eq(schema.memberAvatars.source, 'google'),
      }),
    database(env.DB)
      .delete(schema.pendingAvatarObjects)
      .where(
        and(
          eq(schema.pendingAvatarObjects.objectKey, key),
          exists(
            database(env.DB)
              .select({ userId: schema.memberAvatars.userId })
              .from(schema.memberAvatars)
              .where(eq(schema.memberAvatars.objectKey, key)),
          ),
        ),
      ),
  ];
  if (name !== undefined)
    statements.push(
      database(env.DB)
        .update(schema.users)
        .set({ name: name, chosenName: 1 })
        .where(eq(schema.users.id, userId)),
    );
  if (source === 'upload')
    statements.push(
      database(env.DB)
        .delete(schema.profilePhotos)
        .where(eq(schema.profilePhotos.userId, userId)),
    );
  await atomicBatch(database(env.DB), statements);
}

export async function copyGooglePhoto(env: Env, userId: string, picture: unknown) {
  if (
    typeof picture !== 'string' ||
    picture.length > 2048 ||
    !/^https:\/\/lh[0-9]+\.googleusercontent\.com\//.test(picture)
  )
    return;
  if (
    await database(env.DB)
      .select({ '1': sql<number>`${1}`.as('1') })
      .from(schema.memberAvatars)
      .where(
        and(
          eq(schema.memberAvatars.userId, userId),
          eq(schema.memberAvatars.source, 'upload'),
        ),
      )
      .get()
  )
    return;
  const response = await fetch(picture, {
    redirect: 'manual',
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok || Number(response.headers.get('Content-Length')) > 1_000_000)
    throw new Error('Google photo unavailable');
  const bytes = await readBytes(response, 1_000_000);
  let mime: string;
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) mime = 'image/jpeg';
  else if ([137, 80, 78, 71, 13, 10, 26, 10].every((n, i) => bytes[i] === n))
    mime = 'image/png';
  else if (
    String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' &&
    String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP'
  )
    mime = 'image/webp';
  else throw new Error('Unsupported Google photo');
  await storePhoto(env, userId, 'google', bytes, mime);
}

export async function memberPhoto(env: Env, user: { id: string }) {
  const key = await database(env.DB)
    .select({ object_key: schema.memberAvatars.objectKey })
    .from(schema.memberAvatars)
    .where(eq(schema.memberAvatars.userId, user.id))
    .get()
    .then((row) => row?.['object_key'] ?? null);
  const object = key && (await env.DOCUMENTS.get(key));
  if (!object) throw new HttpError(404, 'Photo unavailable.');
  return new Response(object.body as ReadableStream<Uint8Array>, {
    headers: {
      'Content-Type': object.httpMetadata?.contentType ?? 'image/jpeg',
      'Cache-Control': 'private, no-store',
      'Cross-Origin-Resource-Policy': 'same-origin',
    },
  });
}

export async function maintainPhotos(env: Env) {
  const legacy = await database(env.DB)
    .select({ user_id: schema.profilePhotos.userId, jpeg: schema.profilePhotos.jpeg })
    .from(schema.profilePhotos)
    .limit(4)
    .all();
  for (const row of legacy)
    await storePhoto(
      env,
      row.user_id,
      'upload',
      new Uint8Array(row.jpeg),
      'image/jpeg',
    );
  const google = await database(env.DB)
    .select({ id: schema.users.id, google_photo: schema.users.googlePhoto })
    .from(schema.users)
    .where(sql`${schema.users.googlePhoto} IS NOT NULL`)
    .limit(8)
    .all();
  for (const row of google) {
    try {
      await copyGooglePhoto(env, row.id, row.google_photo);
      await database(env.DB)
        .update(schema.users)
        .set({ googlePhoto: null })
        .where(
          and(
            eq(schema.users.id, row.id),
            eq(schema.users.googlePhoto, row.google_photo ?? ''),
          ),
        )
        .run();
    } catch {
      /* Retry a temporary provider failure on the next run. */
    }
  }
  // A failed upload or a Google import superseded by an uploaded photo is private and unreferenced.
  const stale = await database(env.DB)
    .select({ object_key: schema.pendingAvatarObjects.objectKey })
    .from(schema.pendingAvatarObjects)
    .where(lt(schema.pendingAvatarObjects.createdAt, Date.now() - 3600000))
    .limit(50)
    .all();
  for (const row of stale) {
    await env.DOCUMENTS.delete(row.object_key);
    await database(env.DB)
      .delete(schema.pendingAvatarObjects)
      .where(eq(schema.pendingAvatarObjects.objectKey, row.object_key))
      .run();
  }
}
