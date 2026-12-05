import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import { type Env } from '@workers/env.ts';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';

type Milestone =
  | 'Account Created'
  | 'Application Started'
  | 'First Preparation Step Completed'
  | 'Paid Subscription Started';

// Run directly after the successful business write in the same D1 transaction.
export function milestone(
  env: Env,
  event: Milestone,
  id: string,
  user: string,
  properties: Record<string, string> = {},
) {
  return database(env.DB)
    .insert(schema.analyticsMilestones)
    .select(
      database(env.DB)
        .select({
          event: sql<string>`${event}`.as('event'),
          milestoneId: sql<string>`${id}`.as('milestoneId'),
          userId: sql<string>`${user}`.as('userId'),
          properties: sql<string>`${JSON.stringify(properties)}`.as('properties'),
          occurred: sql<number>`${Date.now()}`.as('occurred'),
          delivered: sql<number>`${env.MIXPANEL_PROJECT_TOKEN ? 0 : 1}`.as('delivered'),
        })
        .from(schema.users)
        .where(and(eq(schema.users.id, user), sql`changes()>0`)),
    )
    .onConflictDoNothing();
}

export async function deliverMilestones(
  env: Pick<Env, 'DB' | 'MIXPANEL_PROJECT_TOKEN'>,
) {
  if (!env.MIXPANEL_PROJECT_TOKEN) return;
  const results = await database(env.DB)
    .select({
      rowid: sql<string>`rowid`.as('rowid'),
      event: schema.analyticsMilestones.event,
      user_id: schema.analyticsMilestones.userId,
      properties: schema.analyticsMilestones.properties,
      occurred: schema.analyticsMilestones.occurred,
    })
    .from(schema.analyticsMilestones)
    .where(eq(schema.analyticsMilestones.delivered, 0))
    .orderBy(asc(schema.analyticsMilestones.occurred), asc(sql`rowid`))
    .limit(500)
    .all();
  if (!results.length) return;
  const payload = results.map((row) => ({
    event: row.event,
    properties: {
      ...JSON.parse(row.properties),
      token: env.MIXPANEL_PROJECT_TOKEN,
      $user_id: row.user_id,
      distinct_id: row.user_id,
      time: row.occurred,
      $insert_id: 'vc-milestone-' + row.rowid,
    },
  }));
  const response = await fetch('https://api-eu.mixpanel.com/track?ip=0&verbose=1', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!response.ok || (await response.json<{ status: number }>()).status !== 1)
    throw new Error('Mixpanel milestone delivery failed');
  await database(env.DB)
    .update(schema.analyticsMilestones)
    .set({ delivered: 1 })
    .where(
      inArray(
        sql<number>`rowid`,
        results.map((row) => row.rowid),
      ),
    )
    .run();
}
