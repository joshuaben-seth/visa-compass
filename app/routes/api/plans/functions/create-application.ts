import { preparationCapacity } from '@/routes/api/billing/helpers/allowances.ts';
import { milestone } from '@/routes/api/analytics/helpers/index.ts';
import { billingMode, openPathway } from '@/routes/api/billing/helpers/access.ts';
import {
  applicationPathway,
  requirePreparationChecklist,
} from '@/routes/api/plans/helpers/applications.ts';
import { applicationPayload } from '@/routes/api/plans/helpers/payloads.ts';
import { HttpError, json } from '@/routes/api/shared/http.ts';
import { endpoint, identifier, payload } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import { hasPaidAccess } from '@db/conditions.ts';
import * as schema from '@db/schema.ts';
import { and, eq, or, sql } from 'drizzle-orm';
export const createApplication = endpoint(
  { member: true },
  async ({ request, env, user, guest, subject }) => {
    const input = await payload(request, applicationPayload);
    const pathwayId = identifier(input.pathwayId, 'pathway');
    const passport = input.passport;

    const previous = await database(env.DB)
      .select({ id: schema.plans.id })
      .from(schema.plans)
      .where(
        and(eq(schema.plans.userId, user.id), eq(schema.plans.pathwayId, pathwayId)),
      )
      .get();
    if (previous) return json(previous);
    const { pathway } = await openPathway(env, user, pathwayId, {
      subject,
      visitor: 'visitor:' + guest.id,
    });
    requirePreparationChecklist(pathway);
    const limitError = () =>
      Object.assign(new HttpError(402, 'Subscribe to start another preparation.'), {
        details: { gate: 'subscription' },
      });
    const db = database(env.DB);
    const allowed = await db
      .select({ id: schema.users.id })
      .from(schema.users)
      .where(
        and(
          eq(schema.users.id, user.id),
          or(
            preparationCapacity(db, user.id),
            hasPaidAccess(db, user.id, billingMode(env)),
          ),
        ),
      )
      .get();
    if (!allowed) throw limitError();
    const id = crypto.randomUUID();
    const [insertion] = await database(env.DB).batch([
      database(env.DB)
        .insert(schema.plans)
        .select(
          database(env.DB)
            .select({
              id: sql<string>`${id}`.as('id'),
              userId: sql<string>`${user.id}`.as('userId'),
              pathwayId: sql<string>`${pathwayId}`.as('pathwayId'),
              snapshot:
                sql<string>`${JSON.stringify(await applicationPathway(env, user, pathway, passport))}`.as(
                  'snapshot',
                ),
              createdAt: sql<string>`${schema.plans.createdAt.default ?? null}`.as(
                'createdAt',
              ),
              note: sql<string>`${''}`.as('note'),
            })
            .from(schema.users)
            .where(
              and(
                eq(schema.users.id, user.id),
                or(
                  preparationCapacity(database(env.DB), user.id),
                  hasPaidAccess(database(env.DB), user.id, billingMode(env)),
                ),
              ),
            ),
        )
        .onConflictDoNothing({ target: [schema.plans.userId, schema.plans.pathwayId] })
        .returning({ id: schema.plans.id }),
      milestone(env, 'Application Started', id, user.id, { pathway_id: pathwayId }),
    ]);
    const created = insertion[0];
    if (!created) {
      const existing = await database(env.DB)
        .select({ id: schema.plans.id })
        .from(schema.plans)
        .where(
          and(eq(schema.plans.userId, user.id), eq(schema.plans.pathwayId, pathwayId)),
        )
        .get();
      if (existing) return json(existing);
      throw limitError();
    }
    return json(created, 201);
  },
);
