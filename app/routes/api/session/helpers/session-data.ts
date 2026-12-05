import { googleEnabled } from '@/routes/api/auth/helpers/authentication.ts';
import { policyState } from '@/routes/api/policies/helpers/policy-state.ts';
import { json } from '@/routes/api/shared/http.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import { documentTags } from '@shared/document-tags.ts';
import { type Member } from '@shared/types.ts';
import { type Env } from '@workers/env.ts';
import { and, count, eq, gte, ne, notExists, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
export const passkeyAccountsA = alias(schema.passkeyAccounts, 'a');
export const usersU = alias(schema.users, 'u');

export async function sessionResponse(
  env: Env,
  user: Member | null,
  guest: { id: string; cookie?: string },
  subject: string,
) {
  const legacy =
    !user &&
    Boolean(
      await database(env.DB)
        .select({ '1': sql<number>`${1}`.as('1') })
        .from(passkeyAccountsA)
        .innerJoin(usersU, eq(usersU.id, passkeyAccountsA.userId))
        .where(eq(usersU.email, ''))
        .limit(1)
        .get(),
    );
  const response = json({
    user,
    mixpanelToken: env.MIXPANEL_PROJECT_TOKEN,
    translationEnabled: Boolean(env.GOOGLE_TRANSLATE_API_KEY),
    policies: await policyState(env, subject),
    documentTags,
    google: googleEnabled(env),
    email: Boolean(env.RESEND_API_KEY && env.RESEND_FROM_EMAIL),
    legacy,
  });
  if (!user && guest.cookie) response.headers.set('Set-Cookie', guest.cookie);
  return response;
}

export async function notificationCount(env: Env, user: Member) {
  const db = database(env.DB);
  const reviews = db
    .select({ count: count() })
    .from(schema.validationRequests)
    .where(
      and(
        eq(schema.validationRequests.userId, user.id),
        ne(schema.validationRequests.state, 'open'),
        eq(schema.validationRequests.seen, 0),
      ),
    );
  const updates = db
    .select({ count: count() })
    .from(schema.plans)
    .innerJoin(
      schema.pathwayUpdates,
      and(
        eq(schema.pathwayUpdates.pathwayId, schema.plans.pathwayId),
        gte(schema.pathwayUpdates.createdAt, schema.plans.createdAt),
      ),
    )
    .where(
      and(
        eq(schema.plans.userId, user.id),
        notExists(
          db
            .select({ updateId: schema.readUpdates.updateId })
            .from(schema.readUpdates)
            .where(
              and(
                eq(schema.readUpdates.updateId, schema.pathwayUpdates.id),
                eq(schema.readUpdates.userId, user.id),
              ),
            ),
        ),
      ),
    );
  return json(
    await db
      .select({ unread: sql<number>`${reviews} + ${updates}`.as('unread') })
      .from(schema.users)
      .where(eq(schema.users.id, user.id))
      .get(),
  );
}
