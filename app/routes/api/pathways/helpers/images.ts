import { HttpError } from '@/routes/api/shared/http.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import { type Env } from '@workers/env.ts';
import { and, eq, sql } from 'drizzle-orm';

declare const caches: { readonly default: Cache };

interface ImageStorage {
  DB: D1Database;
  DOCUMENTS: {
    put(
      key: string,
      bytes: Uint8Array,
      options: { httpMetadata: { contentType: string } },
    ): Promise<unknown>;
  };
}

const imageKey = (id: string) => 'pathway-images/' + id + '.jpg';

const imageHeaders = {
  'Content-Type': 'image/jpeg',
  'Cache-Control': 'public, max-age=31536000, immutable',
};

export async function storePathwayImage(
  env: ImageStorage,
  id: string,
  bytes: Uint8Array,
) {
  await env.DOCUMENTS.put(imageKey(id), bytes, {
    httpMetadata: { contentType: 'image/jpeg' },
  });
}

export async function pathwayImage(
  request: Request,
  env: Env,
  id: string,
  ctx: ExecutionContext,
) {
  const cacheKey = new URL(imageKey(id), new URL(request.url).origin);
  const cached = await caches.default.match(cacheKey).catch((): undefined => undefined);
  if (cached)
    return new Response(request.method === 'HEAD' ? null : cached.body, {
      headers: imageHeaders,
    });

  const head = request.method === 'HEAD';
  const key = imageKey(id);
  const readObject = () => (head ? env.DOCUMENTS.head(key) : env.DOCUMENTS.get(key));
  let object = await readObject();
  let body: BodyInit = (object as R2ObjectBody | null)
    ?.body as ReadableStream<Uint8Array>;
  if (!object) {
    const row = await database(env.DB)
      .select({ content: schema.pathwayImages.content })
      .from(schema.pathwayImages)
      .where(eq(schema.pathwayImages.id, id))
      .get();
    if (!row) throw new HttpError(404, 'Card image not found.');
    const bytes = new Uint8Array(row.content);
    if (bytes.length) body = bytes;
    else {
      // The daily copy may have finished between the R2 read and the D1 lookup.
      object = await readObject();
      if (!object) throw new HttpError(404, 'Card image not found.');
      body = (object as R2ObjectBody).body as ReadableStream<Uint8Array>;
    }
  }
  const response = new Response(head ? null : body, { headers: imageHeaders });
  if (!head) ctx.waitUntil(caches.default.put(cacheKey, response.clone()));
  return response;
}

// Keep old image URLs readable throughout the copy. A failed copy is picked up on the next run.
export async function migratePathwayImages(env: ImageStorage) {
  const results = await database(env.DB)
    .select({ id: schema.pathwayImages.id })
    .from(schema.pathwayImages)
    .where(sql`length(${schema.pathwayImages.content})>0`)
    .limit(8)
    .all();
  for (const { id } of results) {
    const bytes = await database(env.DB)
      .select({ content: schema.pathwayImages.content })
      .from(schema.pathwayImages)
      .where(
        and(
          eq(schema.pathwayImages.id, id),
          sql`length(${schema.pathwayImages.content})>0`,
        ),
      )
      .get()
      .then((row) => row?.['content'] ?? null);
    if (bytes) {
      await storePathwayImage(env, id, new Uint8Array(bytes));
      await database(env.DB)
        .update(schema.pathwayImages)
        .set({ content: sql`X''` })
        .where(
          and(
            eq(schema.pathwayImages.id, id),
            sql`length(${schema.pathwayImages.content})>0`,
          ),
        )
        .run();
    }
  }
}
