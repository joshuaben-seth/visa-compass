import { HttpError } from '@/routes/api/shared/index.ts';
import type { Env } from '@workers/env.ts';
import { ownedDocument } from './owned-document.ts';
export async function downloadDocument(
  env: Env,
  userId: string,
  id: string,
  request: Request,
) {
  const doc = await ownedDocument(env, userId, id);
  if (!doc || doc.status !== 'ready') throw new HttpError(404, 'Document not found.');
  const object = await env.DOCUMENTS.get(doc.userId + '/' + doc.id);
  if (!object) throw new HttpError(404, 'File not found.');
  const filename = encodeURIComponent(doc.name).replace(
    /['()*]/g,
    (char) => '%' + char.charCodeAt(0).toString(16).toUpperCase(),
  );
  const inlineImage =
    new URL(request.url).searchParams.get('preview') === 'image' &&
    ['image/jpeg', 'image/png'].includes(doc.mime);
  return new Response(object.body as ReadableStream<Uint8Array>, {
    headers: {
      'Content-Type': inlineImage ? doc.mime : 'application/octet-stream',
      'Content-Disposition':
        (inlineImage ? 'inline' : 'attachment') + "; filename*=UTF-8''" + filename,
      'Content-Length': String(object.size),
    },
  });
}
