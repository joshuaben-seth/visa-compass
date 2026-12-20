import { HttpError } from '@/routes/api/shared/index.ts';
import type { Env } from '@workers/env.ts';
import { ownedDocument } from './owned-document.ts';
const safeExtensions: Record<string, RegExp> = {
  'application/pdf': /\.pdf$/i,
  'image/jpeg': /\.jpe?g$/i,
  'image/png': /\.png$/i,
};
const extensions: Record<string, string> = {
  'application/pdf': '.pdf',
  'image/jpeg': '.jpg',
  'image/png': '.png',
};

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
  const cleanName = doc.name.replace(
    /[\x00-\x1f\x7f/\\\u202a-\u202e\u2066-\u2069]/g,
    '_',
  );
  const downloadName = safeExtensions[doc.mime]?.test(cleanName)
    ? cleanName
    : cleanName + (extensions[doc.mime] ?? '.bin');
  const filename = encodeURIComponent(downloadName).replace(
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
      'Cache-Control': 'private, no-store',
      'Cross-Origin-Resource-Policy': 'same-origin',
    },
  });
}
