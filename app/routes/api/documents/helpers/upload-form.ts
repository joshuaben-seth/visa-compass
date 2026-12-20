import { cloudflareContext } from '@/lib/context.ts';
import { getUser } from '@/routes/api/auth/helpers/authentication.ts';
import { HttpError, rate, readBytes } from '@/routes/api/shared/http.ts';
import type { ActionFunctionArgs } from 'react-router';

export async function uploadForm(args: ActionFunctionArgs, fileLimit: number) {
  const { request, context, url } = args;
  const { env } = context.get(cloudflareContext);
  const user = await getUser(request, env, url);
  if (!user) return { error: 'Sign in to access your workspace.', status: 401 };

  const contentType = request.headers.get('Content-Type') ?? '';
  const multipart = /^multipart\/form-data\s*;/i.test(contentType);
  if (!multipart && !/^application\/x-www-form-urlencoded(?:;|$)/i.test(contentType))
    return { error: 'Send a file using the upload form.', status: 415 };

  const formLimit = (multipart ? fileLimit : 0) + 16_384;
  if (Number(request.headers.get('Content-Length')) > formLimit)
    return { error: 'This upload exceeds the size limit.', status: 413 };

  try {
    if (multipart) await rate(env, 'upload-form:' + user.id, 40, 60 * 60_000);
    const bytes = await readBytes(request, formLimit);
    const form = await new Response(bytes, {
      headers: { 'Content-Type': contentType },
    }).formData();
    return { form };
  } catch (error) {
    if (error instanceof HttpError)
      return { error: error.message, status: error.status };
    if (error instanceof TypeError)
      return { error: 'The upload form is invalid.', status: 400 };
    throw error;
  }
}
