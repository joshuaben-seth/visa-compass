import { purgeDeletedObjects } from '@/routes/api/documents/helpers/storage.ts';
import { HttpError, json } from '@/routes/api/shared/http.ts';
import { endpoint, identifier } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import { and, eq, isNull, ne, notExists, sql } from 'drizzle-orm';
export const deleteApplication = endpoint(
  { member: true },
  async ({ env, ctx, params, user }) => {
    const id = identifier(params.planId);

    const reviewed = await database(env.DB)
      .select({ id: schema.documentReviews.id })
      .from(schema.documentReviews)
      .where(
        and(
          eq(schema.documentReviews.planId, id),
          eq(schema.documentReviews.userId, user.id),
        ),
      )
      .get();
    if (reviewed)
      throw new HttpError(
        409,
        'Applications submitted for document review must be kept.',
      );
    if (
      await database(env.DB)
        .select({ id: schema.serviceOrders.id })
        .from(schema.serviceOrders)
        .where(
          and(
            eq(schema.serviceOrders.userId, user.id),
            eq(schema.serviceOrders.planId, id),
            sql`((${schema.serviceOrders.paymentRoute}='card' AND ${schema.serviceOrders.state}='checkout') OR (${schema.serviceOrders.service} IN ('review','staff') AND ${schema.serviceOrders.state} IN ('checkout','complete')) OR ${schema.serviceOrders.state} IN ('paid','staff_queue','applicant','awaiting_funds','fee_due','attention','extra_fee','reconciling'))`,
          ),
        )
        .get()
    )
      throw new HttpError(
        409,
        'This application has a paid service in progress. Contact support before deleting it.',
      );
    const db = database(env.DB);
    const exclusive = and(
      eq(schema.documents.userId, user.id),
      eq(schema.documents.planId, id),
      isNull(schema.documents.tag),
      notExists(
        db
          .select({ documentId: schema.documentLinks.documentId })
          .from(schema.documentLinks)
          .where(
            and(
              eq(schema.documentLinks.documentId, schema.documents.id),
              ne(schema.documentLinks.planId, schema.documents.planId),
            ),
          ),
      ),
    );
    await db.batch([
      db
        .insert(schema.deletedDocumentObjects)
        .select(
          db
            .select({
              objectKey:
                sql<string>`${schema.documents.userId} || '/' || ${schema.documents.id}`.as(
                  'objectKey',
                ),
            })
            .from(schema.documents)
            .where(exclusive),
        )
        .onConflictDoNothing(),
      db.delete(schema.documents).where(exclusive),
      db
        .update(schema.users)
        .set({ freeApplication: null })
        .where(and(eq(schema.users.id, user.id), eq(schema.users.freeApplication, id))),
      db
        .delete(schema.plans)
        .where(and(eq(schema.plans.userId, user.id), eq(schema.plans.id, id))),
    ]);
    ctx.waitUntil(purgeDeletedObjects(env));
    return json({ deleted: true });
  },
);
