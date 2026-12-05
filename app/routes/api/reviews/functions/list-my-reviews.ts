import { json, notModified } from '@/routes/api/shared/http.ts';
import { endpoint, matchesETag } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import { pathways, validationRequests } from '@db/schema.ts';
import { desc, eq, sql } from 'drizzle-orm';
export const listMyReviews = endpoint(
  { member: true, reviewVersion: true },
  async ({ request, env, user }) => {
    const etag = '"' + user.id + '.' + (user.review_version ?? 'initial') + '"';
    if (matchesETag(request, etag)) return notModified({ ETag: etag });
    const reviews = await database(env.DB)
      .select({
        id: validationRequests.id,
        pathway_id: validationRequests.pathwayId,
        title: pathways.title,
        created_at: validationRequests.createdAt,
        closed_at: validationRequests.closedAt,
        reply: validationRequests.reply,
        seen: validationRequests.seen,
        state:
          sql<string>`CASE WHEN ${validationRequests.state}='open' AND ${validationRequests.reviewing}=1 THEN 'reviewing' ELSE ${validationRequests.state} END`.as(
            'state',
          ),
      })
      .from(validationRequests)
      .innerJoin(pathways, eq(pathways.id, validationRequests.pathwayId))
      .where(eq(validationRequests.userId, user.id))
      .orderBy(desc(validationRequests.createdAt), desc(sql`validation_requests.rowid`))
      .all();
    return json(reviews, { headers: { ETag: etag } });
  },
);
