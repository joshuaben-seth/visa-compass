import { conditionalRules } from '@/routes/api/profile/helpers/conditions.ts';
import { enrichPathway } from '@/routes/api/providers/helpers/catalogue.ts';
import { HttpError } from '@/routes/api/shared/http.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import { checklistTag } from '@shared/document-tags.ts';
import type { DocumentSummary, Pathway, Plan } from '@shared/domain.ts';
import { passportCountries } from '@shared/passport-countries.ts';
import { hasPreparationChecklist } from '@shared/preparation.ts';
import { type Member } from '@shared/types.ts';
import { type Env } from '@workers/env.ts';
import { and, desc, eq, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
export const pathwaysLatest = alias(schema.pathways, 'latest');
export const plansP = alias(schema.plans, 'p');
export const pathwayUpdatesU = alias(schema.pathwayUpdates, 'u');
export const pathwaysP = alias(schema.pathways, 'p');
export const plansSave = alias(schema.plans, 'save');
export const readUpdatesR = alias(schema.readUpdates, 'r');
export const pathwaysCurrent = alias(schema.pathways, 'current');
export const documentLinksL = alias(schema.documentLinks, 'l');
export const documentsD = alias(schema.documents, 'd');

export async function ownerPlan(env: Env, user: Member, id: string) {
  const row = await database(env.DB)
    .select({
      id: schema.plans.id,
      user_id: schema.plans.userId,
      pathway_id: schema.plans.pathwayId,
      snapshot: schema.plans.snapshot,
      created_at: schema.plans.createdAt,
      note: schema.plans.note,
    })
    .from(schema.plans)
    .where(and(eq(schema.plans.id, id), eq(schema.plans.userId, user.id)))
    .get();
  if (!row) throw new HttpError(404, 'Plan not found.');
  return {
    id: row.id,
    note: row.note,
    pathwayId: row.pathway_id,
    pathway: JSON.parse(row.snapshot) as Pathway,
    createdAt: row.created_at,
  };
}

export function documentQueries(db: D1Database, planId: string, userId: string) {
  return [
    database(db)
      .select({
        id: documentsD.id,
        item_id: documentLinksL.itemId,
        name: documentsD.name,
        size: documentsD.size,
        mime: documentsD.mime,
        tag: documentsD.tag,
        created_at: documentsD.createdAt,
      })
      .from(documentLinksL)
      .innerJoin(documentsD, eq(documentsD.id, documentLinksL.documentId))
      .where(
        and(
          eq(documentLinksL.planId, planId),
          eq(documentsD.userId, userId),
          eq(documentsD.status, 'ready'),
        ),
      )
      .orderBy(desc(documentsD.createdAt)),
    database(db)
      .select({
        id: schema.documents.id,
        name: schema.documents.name,
        size: schema.documents.size,
        mime: schema.documents.mime,
        tag: schema.documents.tag,
        created_at: schema.documents.createdAt,
        passport_country:
          sql<string>`${database(db).select({ country: schema.memberPassports.countryCode }).from(schema.memberPassports).where(eq(schema.memberPassports.documentId, schema.documents.id))}`.as(
            'passport_country',
          ),
      })
      .from(schema.documents)
      .where(
        and(
          eq(schema.documents.userId, userId),
          sql`${schema.documents.tag} IS NOT NULL`,
          eq(schema.documents.status, 'ready'),
        ),
      )
      .orderBy(desc(schema.documents.createdAt), desc(schema.documents.id)),
  ] as const;
}

export async function planDocuments(env: Env, plan: Plan, user: Member) {
  const [linked, saved] = await database(env.DB).batch(
    documentQueries(env.DB, plan.id, user.id),
  );
  return matchDocuments(plan.pathway, linked, saved);
}

export function matchDocuments(
  pathway: Pathway,
  linked: DocumentSummary[],
  saved: DocumentSummary[],
) {
  for (const item of pathway.requirements) {
    const tag = checklistTag(item);
    const match = saved.find(
      (doc) =>
        doc.tag === tag &&
        (tag !== 'passport' ||
          !pathway.application_passport ||
          doc.passport_country === pathway.application_passport),
    );
    if (match && !linked.some((doc) => doc.item_id === item.id))
      linked.push({ ...match, item_id: item.id, automatic: true });
  }
  return linked;
}

export async function applicationPathway(
  env: Env,
  user: Member,
  pathway: Pathway,
  passport: unknown,
) {
  const profile = await database(env.DB)
    .select({ answers: schema.eligibilityProfiles.answers })
    .from(schema.eligibilityProfiles)
    .where(eq(schema.eligibilityProfiles.userId, user.id))
    .get();
  const answers = JSON.parse(profile?.answers || '{}');
  if (pathway.imported)
    pathway = await enrichPathway(env, pathway, {
      passport,
      residence: answers.residence,
    });
  pathway = {
    ...pathway,
    eligibilityConditions: conditionalRules(pathway.rules, answers),
  };
  pathway = {
    ...pathway,
    requirements: pathway.requirements.filter(
      (item) =>
        !conditionalRules(item.conditions, answers).some((c) => c.state === 'unmet'),
    ),
  };
  requirePreparationChecklist(pathway);
  const eligible = pathway.passport_countries || [];
  if (
    !passport &&
    !eligible.length &&
    !pathway.requirements.some((step) => step.passport_countries?.length)
  )
    return pathway;
  if (
    typeof passport !== 'string' ||
    !passportCountries([passport]) ||
    (eligible.length && !eligible.includes(passport))
  ) {
    throw Object.assign(
      new HttpError(400, 'Choose the passport you will use for this application.'),
      { details: { passportChoices: eligible } },
    );
  }
  const prepared = {
    ...pathway,
    application_passport: passport,
    requirements: pathway.requirements.filter(
      (step) =>
        !step.passport_countries?.length || step.passport_countries.includes(passport),
    ),
  };
  requirePreparationChecklist(prepared);
  return prepared;
}

export function requirePreparationChecklist(pathway: Pathway) {
  if (pathway.informationOnly)
    throw new HttpError(
      409,
      'This pathway is currently available for information only.',
    );
  if (!hasPreparationChecklist(pathway))
    throw new HttpError(
      409,
      'A preparation checklist is not available for this pathway yet.',
    );
}
