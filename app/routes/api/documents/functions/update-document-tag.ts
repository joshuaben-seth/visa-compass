import { endpoint, HttpError, identifier, payload } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import { documents, memberPassports } from '@db/schema.ts';
import { validateTag } from '@shared/document-tags.ts';
import { and, eq, notExists, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { ownedDocument } from '../helpers/owned-document.ts';
export const updateDocumentTag = endpoint(
  { member: true },
  async ({ request, env, user, params }) => {
    const id = identifier(params.documentId);
    const { tag } = await payload(request, z.object({ tag: z.unknown() }));
    const checked = validateTag(tag);
    const db = database(env.DB);
    const doc = await ownedDocument(env, user.id, id);
    if (!doc || doc.status !== 'ready') throw new HttpError(404, 'Document not found.');
    const result = await db
      .update(documents)
      .set({ tag: checked })
      .where(
        and(
          eq(documents.id, id),
          eq(documents.userId, user.id),
          eq(documents.status, 'ready'),
          or(
            sql`${checked}='passport'`,
            notExists(
              db
                .select({ userId: memberPassports.userId })
                .from(memberPassports)
                .where(eq(memberPassports.documentId, id)),
            ),
          ),
        ),
      )
      .run();
    if (!result.meta.changes)
      throw new HttpError(
        409,
        'Remove the passport from your profile before changing its document type.',
      );
    return { saved: true };
  },
);
