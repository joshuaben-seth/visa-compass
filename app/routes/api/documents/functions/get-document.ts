import { endpoint, identifier } from '@/routes/api/shared/index.ts';
import { downloadDocument } from '../helpers/download-document.ts';
export const getDocument = endpoint(
  { member: true },
  async ({ request, env, user, params }) =>
    downloadDocument(env, user.id, identifier(params.documentId), request),
);
