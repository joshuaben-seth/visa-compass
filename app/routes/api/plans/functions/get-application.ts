import { allowances } from '@/routes/api/billing/helpers/allowances.ts';
import { billingMode, editableCondition } from '@/routes/api/billing/helpers/access.ts';
import {
  documentQueries,
  matchDocuments,
  pathwaysLatest,
  plansP,
} from '@/routes/api/plans/helpers/applications.ts';
import { HttpError, json } from '@/routes/api/shared/http.ts';
import { endpoint, identifier } from '@/routes/api/shared/index.ts';
import { supportData, supportQueries } from '@/routes/api/support/helpers/queries.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import { checklistTag } from '@shared/document-tags.ts';
import type { Pathway } from '@shared/domain.ts';
import { and, eq, inArray } from 'drizzle-orm';
export const getApplication = endpoint(
  { member: true },
  async ({ env, url, params, user }) => {
    const id = identifier(params.planId);
    const includeSupport = url.searchParams.get('include') === 'support';

    const db = env.DB;
    const plan = await database(db)
      .select({
        snapshot: plansP.snapshot,
        note: plansP.note,
        revision: pathwaysLatest.revision,
        published: inArray(
          pathwaysLatest.id,
          database(db)
            .select({ id: schema.visiblePathways.id })
            .from(schema.visiblePathways),
        ),
        editable: editableCondition(database(db), user.id, id, billingMode(env)),
      })
      .from(plansP)
      .innerJoin(schema.users, eq(schema.users.id, plansP.userId))
      .innerJoin(pathwaysLatest, eq(pathwaysLatest.id, plansP.pathwayId))
      .where(and(eq(plansP.userId, user.id), eq(plansP.id, id)))
      .get();
    if (!plan) throw new HttpError(404, 'Plan not found.');
    const [checks, linked, saved, notes] = await database(db).batch([
      database(db)
        .select({ item_id: schema.planChecks.itemId })
        .from(schema.planChecks)
        .where(eq(schema.planChecks.planId, id)),
      ...documentQueries(db, id, user.id),
      database(db)
        .select({ item_id: schema.stepNotes.itemId, note: schema.stepNotes.note })
        .from(schema.stepNotes)
        .where(eq(schema.stepNotes.planId, id)),
    ]);
    const support = includeSupport
      ? supportData(await database(db).batch(supportQueries(db, id)))
      : undefined;
    const pathway = JSON.parse(plan.snapshot) as Pathway;
    const {
      id: pathwayId,
      title,
      country,
      country_code,
      category,
      requirements,
      source,
      revision,
    } = pathway;
    return json({
      id,
      note: plan.note,
      editable: Boolean(plan.editable),
      canChoose: !user.free_application && (await allowances(env)).preparationLimit > 0,
      pathway: {
        id: pathwayId,
        title,
        country,
        country_code,
        category,
        application_passport: pathway.application_passport,
        requirements: requirements.map((item) => ({
          ...item,
          documentTag: checklistTag(item),
        })),
        source,
        revision,
      },
      completed: (checks as { item_id: string }[]).map((row) => row.item_id),
      documents: matchDocuments(pathway, linked, saved),
      notes: Object.fromEntries(
        (notes as { item_id: string; note: string }[]).map((row) => [
          row.item_id,
          row.note,
        ]),
      ),
      latest: { revision: plan.revision, published: plan.published },
      ...(includeSupport && { support }),
    });
  },
);
