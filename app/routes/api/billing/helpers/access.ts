import { unpack } from '@/routes/api/pathways/helpers/catalogue.ts';
import { enrichPathway } from '@/routes/api/providers/helpers/catalogue.ts';
import { HttpError } from '@/routes/api/shared/http.ts';
import { database, type Database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import { type Member } from '@shared/types.ts';
import { type Env } from '@workers/env.ts';
import {
  and,
  count,
  countDistinct,
  eq,
  exists,
  gt,
  inArray,
  lt,
  notExists,
  or,
  sql,
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import { hasPaidAccess } from '@db/conditions.ts';
import { preparationLimit } from './allowances.ts';
export const visiblePathwaysP = schema.visiblePathways;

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
  access?: { subject: string; visitor: string },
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
  if (access) await recordPathwayView(env, user, id, access);
  const pathway = await enrichPathway(env, unpack(row));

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
  return { pathway };
}

async function recordPathwayView(
  env: Env,
  user: Member | null,
  id: string,
  { subject, visitor }: { subject: string; visitor: string },
) {
  const db = database(env.DB);
  const views = schema.pathwayViews;
  const viewers = [
    ...new Set([subject, visitor, ...(user ? ['member:' + user.id] : [])]),
  ];
  const totals = db
    .select({ total: countDistinct(views.pathwayId) })
    .from(views)
    .where(inArray(views.viewer, viewers));
  const previous = db
    .select({ id: views.pathwayId })
    .from(views)
    .where(and(inArray(views.viewer, viewers), eq(views.pathwayId, id)));
  const limit = db
    .select({ limit: schema.accessSettings.pathwayLimit })
    .from(schema.accessSettings)
    .where(eq(schema.accessSettings.id, 1));
  const claim = await db
    .insert(views)
    .select(
      db
        .select({
          viewer: sql<string>`${subject}`.as('viewer'),
          pathwayId: sql<string>`${id}`.as('pathwayId'),
          opened: sql<number>`${Date.now()}`.as('opened'),
        })
        .from(visiblePathwaysP)
        .where(
          and(
            eq(visiblePathwaysP.id, id),
            or(
              exists(previous),
              sql`(${limit}) is null`,
              lt(sql<number>`(${totals})`, sql<number>`(${limit})`),
              user ? hasPaidAccess(db, user.id, billingMode(env)) : undefined,
            ),
          ),
        ),
    )
    .onConflictDoUpdate({
      target: [views.viewer, views.pathwayId],
      set: { opened: sql`${views.opened}` },
    })
    .returning({ id: views.pathwayId })
    .get();
  if (!claim)
    throw Object.assign(
      new HttpError(
        402,
        'You’ve reached your free pathway limit. Subscribe to open more pathways.',
      ),
      { details: { gate: 'subscription' } },
    );
}

export function editableCondition(
  db: Database,
  userId: string,
  planId: string,
  mode: string,
) {
  const candidate = alias(schema.plans, 'editable_candidate');
  const limit = preparationLimit(db);
  const target = alias(schema.plans, 'editable_target');
  const ahead = db
    .select({ total: count() })
    .from(candidate)
    .innerJoin(target, eq(target.id, planId))
    .where(
      and(
        eq(candidate.userId, userId),
        sql`${candidate.id} != ${target.id}`,
        or(
          eq(candidate.id, schema.users.freeApplication),
          sql`(${candidate.createdAt}, ${candidate.id}) < (${target.createdAt}, ${target.id})`,
        ),
      ),
    );
  const multiple = db
    .select({ id: candidate.id })
    .from(candidate)
    .where(eq(candidate.userId, userId))
    .limit(1)
    .offset(1);
  return sql<boolean>`(
    ${hasPaidAccess(db, userId, mode)} or
    (${limit} > 0 and (
      ${schema.users.freeApplication} = ${planId} or
      ((${ahead}) < ${limit} and (${limit} > 1 or ${notExists(multiple)}))
    ))
  )`;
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
    throw new HttpError(409, 'This preparation is read-only with your current access.');
}
