import { endpoint } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import { pathways, users, validationRequests } from '@db/schema.ts';
import { desc, eq, sql } from 'drizzle-orm';
export const listValidationRequests = endpoint(
  { admin: 'validation' },
  async ({ env }) => {
    const requests = await database(env.DB)
      .select({
        id: validationRequests.id,
        pathway_id: validationRequests.pathwayId,
        user_id: validationRequests.userId,
        reason: validationRequests.reason,
        state: validationRequests.state,
        staff_note: validationRequests.staffNote,
        created_at: validationRequests.createdAt,
        closed_at: validationRequests.closedAt,
        reviewing: validationRequests.reviewing,
        reply: validationRequests.reply,
        seen: validationRequests.seen,
        email: users.email,
        title: pathways.title,
        country: pathways.country,
      })
      .from(validationRequests)
      .leftJoin(users, eq(users.id, validationRequests.userId))
      .innerJoin(pathways, eq(pathways.id, validationRequests.pathwayId))
      .orderBy(
        desc(sql`${validationRequests.state}='open'`),
        desc(validationRequests.createdAt),
      )
      .all();
    return { requests };
  },
);
