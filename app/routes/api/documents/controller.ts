import { controller, type ControllerRoutes } from '@/routes/api/shared/index.ts';
import type { LoaderFunctionArgs } from 'react-router';
import {
  deleteDocument,
  getDocument,
  listDocuments,
  updateDocumentTag,
} from './functions/index.ts';
const routes: ControllerRoutes = {
  '/api/documents': { GET: listDocuments },
  '/api/documents/:documentId': {
    GET: getDocument,
    DELETE: deleteDocument,
    PATCH: updateDocumentTag,
  },
};
export function loader(args: LoaderFunctionArgs) {
  return controller(routes, args);
}
export const action = loader;
