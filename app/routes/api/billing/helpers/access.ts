import { unpack } from '@/routes/api/pathways/helpers/catalogue.ts';
import { enrichPathway } from '@/routes/api/providers/helpers/catalogue.ts';
import { HttpError } from '@/routes/api/shared/http.ts';
import { database, type Database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import { type Member } from '@shared/types.ts';
import { type Env } from '@workers/env.ts';
import {
  and,
  asc,
  count,
  eq,
  exists,
  gt,
  lt,
  lte,
  notExists,
  or,
  sql,
} from 'drizzle-orm';
export const visiblePathwaysP = schema.visiblePathways;

export const day = 86_400_000;

export const billingMode = (env: Pick<Env, 'BACHS_MODE'>) =>
  env.BACHS_MODE === 'live' ? 'live' : 'sandbox';

export async function subscribed(env: Env, user: Member | null) {
  return Boolean(
    user &&
    (await database(env.DB)
      .select({ '1': sql<number>`${1}`.as('1') })
      .from(schema.billingOrders)
      .where(
        and(
          eq(schema.billingOrders.userId, user.id),
          eq(schema.billingOrders.mode, billingMode(env)),
          gt(schema.billingOrders.paidUntil, Date.now()),
        ),
      )
      .limit(1)
      .get()),
  );
}

export function guestIdentity(request: Request) {
  const secure = new URL(request.url).protocol === 'https:';
  const name = secure ? '__Host-vc-visitor' : 'vc-visitor';
  const value = (request.headers.get('Cookie') || '')
    .split(/;\s*/)
    .find((item) => item.startsWith(name + '='))
    ?.slice(name.length + 1);
  if (value && /^[0-9a-f-]{36}$/.test(value)) return { id: value };
  const id = crypto.randomUUID();
  return {
    id,
    cookie:
      name +
      '=' +
      id +
      '; Path=/; HttpOnly; SameSite=Lax; Max-Age=34560000' +
      (secure ? '; Secure' : ''),
  };
}

export async function openPathway(
  env: Env,
  user: Member | null,
  id: string,
  guest?: { id: string },
) {
  const row = await database(env.DB)
    .select({
      id: visiblePathwaysP.id,
      country: visiblePathwaysP.country,
      country_code: visiblePathwaysP.countryCode,
      title: visiblePathwaysP.title,
      category: visiblePathwaysP.category,
      summary: visiblePathwaysP.summary,
      eligibility: visiblePathwaysP.eligibility,
      requirements: visiblePathwaysP.requirements,
      source: visiblePathwaysP.source,
      fees: visiblePathwaysP.fees,
      timing: visiblePathwaysP.timing,
      published: visiblePathwaysP.published,
      reviewed_on: visiblePathwaysP.reviewedOn,
      revision: visiblePathwaysP.revision,
      archived: visiblePathwaysP.archived,
      ai_enabled: visiblePathwaysP.aiEnabled,
      ai_validated_at: visiblePathwaysP.aiValidatedAt,
      ai_validated_revision: visiblePathwaysP.aiValidatedRevision,
      ai_checked_at: visiblePathwaysP.aiCheckedAt,
      ai_status: visiblePathwaysP.aiStatus,
      facts: visiblePathwaysP.facts,
      research_evidence: visiblePathwaysP.researchEvidence,
      image_id: visiblePathwaysP.imageId,
      passport_countries: visiblePathwaysP.passportCountries,
      imported: visiblePathwaysP.imported,
      import_version: visiblePathwaysP.importVersion,
      editor_override: visiblePathwaysP.editorOverride,
    })
    .from(visiblePathwaysP)
    .where(
      and(
        eq(visiblePathwaysP.id, id),
        eq(visiblePathwaysP.published, 1),
        eq(visiblePathwaysP.archived, 0),
      ),
    )
    .get();
  if (!row) throw new HttpError(404, 'This pathway is unavailable.');
  const pathway = await enrichPathway(env, unpack(row));
  async function opened(remaining: number | null) {
    if (user)
      await database(env.DB)
        .insert(schema.memberPathwayHistory)
        .values({ userId: user.id, pathwayId: id, lastViewed: Date.now() })
        .onConflictDoUpdate({
          target: [
            schema.memberPathwayHistory.userId,
            schema.memberPathwayHistory.pathwayId,
          ],
          set: {
            lastViewed: sql`max(${schema.memberPathwayHistory.lastViewed},excluded.last_viewed)`,
          },
        })
        .run();
    return { pathway, remaining };
  }
  if (await subscribed(env, user)) return opened(null);
  if (!user && !guest) throw new HttpError(401, 'Visitor identity is required.');
  const viewer = user ? 'member:' + user.id : 'guest:' + guest!.id;
  const limit = user ? 3 : 2;
  const now = Date.now();
  const db = env.DB;
  const [, , views] = await database(db).batch([
    database(db)
      .delete(schema.pathwayViews)
      .where(
        and(
          eq(schema.pathwayViews.viewer, viewer),
          lte(schema.pathwayViews.opened, user ? now - day : 0),
        ),
      ),
    database(db)
      .insert(schema.pathwayViews)
      .select(
        database(db)
          .select({
            viewer: sql<string>`${viewer}`.as('viewer'),
            pathwayId: sql<string>`${id}`.as('pathwayId'),
            opened: sql<number>`${now}`.as('opened'),
          })
          .from(schema.pathways)
          .where(
            and(
              eq(schema.pathways.id, id),
              lt(
                sql<number>`${database(db).select({ count: count() }).from(schema.pathwayViews).where(eq(schema.pathwayViews.viewer, viewer))}`,
                limit,
              ),
            ),
          ),
      )
      .onConflictDoNothing(),
    database(db)
      .select({
        pathway_id: schema.pathwayViews.pathwayId,
        opened: schema.pathwayViews.opened,
      })
      .from(schema.pathwayViews)
      .where(eq(schema.pathwayViews.viewer, viewer))
      .orderBy(asc(schema.pathwayViews.opened)),
  ]);
  if (!views.some((item) => item.pathway_id === id)) {
    const error = new HttpError(
      user ? 402 : 401,
      user
        ? 'Your three free pathway views are in use.'
        : 'Create a free account to read this pathway.',
    );
    error.details = {
      gate: user ? 'subscription' : 'signup',
      title: row.title,
      nextView: user ? views[0].opened + day : null,
    };
    throw error;
  }
  return opened(limit - views.length);
}

export function editableCondition(
  db: Database,
  userId: string,
  planId: string,
  mode: string,
  now = Date.now(),
) {
  return (
    or(
      exists(
        db
          .select({ id: schema.billingOrders.id })
          .from(schema.billingOrders)
          .where(
            and(
              eq(schema.billingOrders.userId, userId),
              eq(schema.billingOrders.mode, mode),
              gt(schema.billingOrders.paidUntil, now),
            ),
          ),
      ),
      eq(schema.users.freeApplication, planId),
      notExists(
        db
          .select({ id: schema.plans.id })
          .from(schema.plans)
          .where(eq(schema.plans.userId, userId))
          .limit(1)
          .offset(1),
      ),
    ) ?? sql`false`
  );
}

export async function editableApplication(env: Env, user: Member, id: string) {
  const db = database(env.DB);
  const row = await db
    .select({ editable: editableCondition(db, user.id, id, billingMode(env)) })
    .from(schema.users)
    .where(eq(schema.users.id, user.id))
    .get();
  return Boolean(row?.editable);
}

export async function requireEditable(env: Env, user: Member, id: string) {
  if (!(await editableApplication(env, user, id)))
    throw new HttpError(409, 'Choose your editable application in Applications.');
}
