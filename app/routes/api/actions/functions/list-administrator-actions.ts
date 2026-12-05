import { HttpError, json } from '@/routes/api/shared/http.ts';
import { endpoint } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import { staffPages } from '@shared/staff-pages.ts';
import { and, asc, desc, eq, gt, lt, type SQL } from 'drizzle-orm';
export const listAdministratorActions = endpoint(
  { admin: 'actions' },
  async ({ env, url }) => {
    const filters: SQL[] = [];
    const module = url.searchParams.get('module');
    const actor = url.searchParams.get('actor');
    if (module) {
      if (!staffPages.some(([key]) => key === module))
        throw new HttpError(400, 'Choose a listed module.');
      filters.push(eq(schema.adminActions.module, module));
    }
    if (actor) filters.push(eq(schema.adminActions.actorId, actor));
    const older = url.searchParams.get('older');
    const newer = url.searchParams.get('newer');
    if (older !== null || newer !== null) {
      const cursor = older ?? newer ?? '';
      if (
        (older !== null && newer !== null) ||
        !/^\d+$/.test(cursor) ||
        !Number.isSafeInteger(Number(cursor)) ||
        Number(cursor) < 1
      )
        throw new HttpError(400, 'Choose a valid log page.');
      filters.push(
        newer
          ? gt(schema.adminActions.id, Number(cursor))
          : lt(schema.adminActions.id, Number(cursor)),
      );
    }
    const entries = await database(env.DB)
      .select({
        id: schema.adminActions.id,
        created_at: schema.adminActions.createdAt,
        actor_id: schema.adminActions.actorId,
        actor_email: schema.adminActions.actorEmail,
        module: schema.adminActions.module,
        action: schema.adminActions.action,
        target: schema.adminActions.target,
        status: schema.adminActions.status,
      })
      .from(schema.adminActions)
      .where(and(...filters))
      .orderBy(newer ? asc(schema.adminActions.id) : desc(schema.adminActions.id))
      .limit(26)
      .all();
    const more = entries.length > 25;
    const items = entries.slice(0, 25);
    if (newer) items.reverse();
    return json({
      items,
      older: items.length && (newer || more) ? items.at(-1)!.id : null,
      newer: items.length && (older || (newer && more)) ? items[0].id : null,
    });
  },
);
