import {
  documentsD,
  pathwaysP,
  plansPl,
} from '@/routes/api/documents/helpers/storage.ts';
import { json } from '@/routes/api/shared/http.ts';
import { endpoint } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import { and, desc, eq } from 'drizzle-orm';
export const listDocuments = endpoint({ member: true }, async ({ env, user }) => {
  return json(
    await database(env.DB)
      .select({
        id: documentsD.id,
        tag: documentsD.tag,
        item_id: documentsD.itemId,
        plan_id: documentsD.planId,
        name: documentsD.name,
        mime: documentsD.mime,
        size: documentsD.size,
        created_at: documentsD.createdAt,
        title: pathwaysP.title,
      })
      .from(documentsD)
      .leftJoin(plansPl, eq(plansPl.id, documentsD.planId))
      .leftJoin(pathwaysP, eq(pathwaysP.id, plansPl.pathwayId))
      .where(and(eq(documentsD.userId, user.id), eq(documentsD.status, 'ready')))
      .orderBy(desc(documentsD.createdAt))
      .all(),
  );
});
