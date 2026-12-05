import type { Env } from './env.ts';
declare const caches: {readonly default: Cache};
import { HttpError } from './http.ts';

interface ImageStorage {
  DB: D1Database;
  DOCUMENTS: { put(key: string, bytes: Uint8Array, options: {httpMetadata:{contentType:string}}): Promise<unknown> };
}

const imageKey = id => 'pathway-images/' + id + '.jpg';
const imageHeaders = {'Content-Type':'image/jpeg','Cache-Control':'public, max-age=31536000, immutable'};

export async function storePathwayImage(env: ImageStorage,id: string,bytes: Uint8Array) {
  await env.DOCUMENTS.put(imageKey(id),bytes,{httpMetadata:{contentType:'image/jpeg'}});
}

export async function pathwayImage(request: Request,env: Env,id: string,ctx: ExecutionContext) {
  const cacheKey = new URL(imageKey(id),new URL(request.url).origin);
  const cached = await caches.default.match(cacheKey).catch(()=>undefined);
  if (cached) return new Response(request.method==='HEAD' ? null : cached.body,{headers:imageHeaders});

  const head = request.method==='HEAD';
  const key = imageKey(id);
  const readObject = () => head ? env.DOCUMENTS.head(key) : env.DOCUMENTS.get(key);
  let object = await readObject();
  let body: BodyInit = (object as R2ObjectBody | null)?.body;
  if (!object) {
    const row = await env.DB.prepare('SELECT content FROM pathway_images WHERE id=?').bind(id).first<{content:number[]}>();
    if (!row) throw new HttpError(404,'Card image not found.');
    const bytes = new Uint8Array(row.content);
    if (bytes.length) body = bytes;
    else {
      // The daily copy may have finished between the R2 read and the D1 lookup.
      object = await readObject();
      if (!object) throw new HttpError(404,'Card image not found.');
      body = (object as R2ObjectBody).body;
    }
  }
  const response = new Response(head ? null : body,{headers:imageHeaders});
  if (!head) ctx.waitUntil(caches.default.put(cacheKey,response.clone()));
  return response;
}

// Keep old image URLs readable throughout the copy. A failed copy is picked up on the next run.
export async function migratePathwayImages(env: ImageStorage) {
  const {results} = await env.DB.prepare('SELECT id FROM pathway_images WHERE length(content)>0 LIMIT 8').all<{id:string}>();
  for (const {id} of results) {
    const bytes = await env.DB.prepare('SELECT content FROM pathway_images WHERE id=? AND length(content)>0').bind(id).first<number[]>('content');
    if (bytes) {
      await storePathwayImage(env,id,new Uint8Array(bytes));
      await env.DB.prepare("UPDATE pathway_images SET content=X'' WHERE id=? AND length(content)>0").bind(id).run();
    }
  }
}
