import { billingMode } from '@/routes/api/billing/helpers/access.ts';
import { json } from '@/routes/api/shared/http.ts';
import { endpoint } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import { and, count, countDistinct, desc, eq, gt, gte, sql } from 'drizzle-orm';
export const getStatistics = endpoint({ admin: 'statistics' }, async ({ env }) => {
  const db = database(env.DB);
  const since = new Date(Date.now() - 13 * 86_400_000).toISOString().slice(0, 10);
  const [totals, signups, saves, pathways] = await db.batch([
    db
      .select({
        accounts: count(),
        subscribers: sql<number>`(${db
          .select({ count: countDistinct(schema.billingOrders.userId) })
          .from(schema.billingOrders)
          .where(
            and(
              eq(schema.billingOrders.mode, billingMode(env)),
              gt(schema.billingOrders.paidUntil, Date.now()),
            ),
          )})`.as('subscribers'),
        applications:
          sql<number>`(${db.select({ count: count() }).from(schema.plans)})`.as(
            'applications',
          ),
        preparing:
          sql<number>`(${db.select({ count: countDistinct(schema.plans.userId) }).from(schema.plans)})`.as(
            'preparing',
          ),
      })
      .from(schema.users),
    db
      .select({
        day: sql<string>`date(${schema.users.createdAt})`.as('day'),
        count: count(),
      })
      .from(schema.users)
      .where(gte(schema.users.createdAt, since))
      .groupBy(sql`date(${schema.users.createdAt})`),
    db
      .select({
        day: sql<string>`date(${schema.plans.createdAt})`.as('day'),
        count: count(),
      })
      .from(schema.plans)
      .where(gte(schema.plans.createdAt, since))
      .groupBy(sql`date(${schema.plans.createdAt})`),
    db
      .select({
        title: schema.pathways.title,
        country: schema.pathways.country,
        saves: count(),
      })
      .from(schema.plans)
      .innerJoin(schema.pathways, eq(schema.pathways.id, schema.plans.pathwayId))
      .groupBy(schema.pathways.id)
      .orderBy(
        desc(count()),
        schema.pathways.title,
        schema.pathways.country,
        schema.pathways.id,
      )
      .limit(5),
  ]);
  const days = Array.from({ length: 14 }, (_, index) => {
    const day = new Date(Date.now() - (13 - index) * 86_400_000)
      .toISOString()
      .slice(0, 10);
    return {
      day,
      signups: signups.find((row) => row.day === day)?.count ?? 0,
      saves: saves.find((row) => row.day === day)?.count ?? 0,
    };
  });
  return json({
    ...totals[0],
    recent: days.slice(7).reduce((sum, day) => sum + day.signups, 0),
    days,
    pathways,
  });
});
