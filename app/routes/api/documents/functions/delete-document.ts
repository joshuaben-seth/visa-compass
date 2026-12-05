import { endpoint, identifier } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import { documents } from '@db/schema.ts';
import { and, eq } from 'drizzle-orm';
import { ownedDocument } from '../helpers/owned-document.ts';
export const deleteDocument = endpoint(
  { member: true },
  async ({ env, user, params }) => {
    const id = identifier(params.documentId);
    const doc = await ownedDocument(env, user.id, id);
    if (!doc) return { success: true };
    const db = database(env.DB);
    await db
      .update(documents)
      .set({ status: 'deleting' })
      .where(and(eq(documents.id, id), eq(documents.userId, user.id)))
      .run();
    await env.DOCUMENTS.delete(doc.userId + '/' + id);
    await db
      .delete(documents)
      .where(
        and(
          eq(documents.id, id),
          eq(documents.userId, user.id),
          eq(documents.status, 'deleting'),
        ),
      )
      .run();
    return { success: true };
  },
);
