import {
  endpoint,
  HttpError,
  json,
  pageNumber,
  validate,
} from '@/routes/api/shared/index.ts';
import { pageSize, userFields } from '@/routes/api/users/helpers/directory.ts';
import { database } from '@db/client.ts';
import * as s from '@db/schema.ts';
import {
  and,
  desc,
  eq,
  exists,
  isNotNull,
  isNull,
  ne,
  notExists,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { z } from 'zod';
export const listUsers = endpoint({ admin: 'users' }, async ({ env, url }) => {
  const db = database(env.DB);
  const page = validate(pageNumber, url.searchParams.get('page') ?? undefined);
  const query = validate(z.string().trim().max(254), url.searchParams.get('q') ?? '');
  const conditions: SQL[] = [];
  if (query)
    conditions.push(
      or(
        sql`instr(lower(${s.users.name}),lower(${query}))`,
        sql`instr(lower(${s.users.email}),lower(${query}))`,
        eq(s.users.id, query),
      )!,
    );
  const passport = url.searchParams.get('passport');
  if (passport) {
    validate(z.string().regex(/^[A-Z]{2}$/), passport);
    conditions.push(
      exists(
        db
          .select({ userId: s.memberPassports.userId })
          .from(s.memberPassports)
          .where(
            and(
              eq(s.memberPassports.userId, s.users.id),
              eq(s.memberPassports.countryCode, passport),
            ),
          ),
      ),
    );
  }
  const fields = userFields(db, env);
  const filters: Record<string, Record<string, SQL | undefined>> = {
    role: {
      Member: isNull(s.backofficeAdmins.id),
      Staff: and(isNotNull(s.backofficeAdmins.id), eq(s.backofficeAdmins.owner, 0)),
      Owner: eq(s.backofficeAdmins.owner, 1),
    },
    subscription: {
      Paid: sql`${fields.paid.sql}`,
      Free: sql`NOT (${fields.paid.sql})`,
    },
    applications: {
      Started: exists(
        db
          .select({ id: s.plans.id })
          .from(s.plans)
          .where(eq(s.plans.userId, s.users.id)),
      ),
      None: notExists(
        db
          .select({ id: s.plans.id })
          .from(s.plans)
          .where(eq(s.plans.userId, s.users.id)),
      ),
    },
  };
  for (const [key, options] of Object.entries(filters)) {
    const value = url.searchParams.get(key);
    if (!value) continue;
    if (!Object.hasOwn(options, value))
      throw new HttpError(400, 'Choose a listed filter.');
    const condition = options[value];
    if (condition) conditions.push(condition);
  }
  const users = await db
    .select(fields)
    .from(s.users)
    .leftJoin(
      s.backofficeAdmins,
      and(eq(s.backofficeAdmins.email, s.users.email), ne(s.users.email, '')),
    )
    .where(and(...conditions))
    .orderBy(desc(s.users.createdAt), s.users.id)
    .limit(pageSize + 1)
    .offset((page - 1) * pageSize)
    .all();
  return json({
    users: users.slice(0, pageSize),
    more: users.length > pageSize,
    page,
  });
});
