import { json } from '@/routes/api/shared/http.ts';
import { endpoint } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import { jsonItems } from '@db/json.ts';
import * as schema from '@db/schema.ts';
import {
  and,
  count,
  desc,
  eq,
  exists,
  inArray,
  notExists,
  notInArray,
  or,
  sql,
} from 'drizzle-orm';
export const getProfile = endpoint({ member: true }, async ({ env, user }) => {
  const db = database(env.DB);
  const passportItems = jsonItems(schema.pathways.passportCountries, '$', 'passport');
  const held = db
    .select({ country: schema.memberPassports.countryCode })
    .from(schema.memberPassports)
    .where(eq(schema.memberPassports.userId, user.id));
  const interests = db
    .select({ category: schema.pathways.category })
    .from(schema.memberPathwayHistory)
    .innerJoin(
      schema.pathways,
      eq(schema.pathways.id, schema.memberPathwayHistory.pathwayId),
    )
    .where(eq(schema.memberPathwayHistory.userId, user.id));
  const passportMatch = sql<number>`json_array_length(${schema.pathways.passportCountries})>0`;
  const interestMatch = inArray(schema.pathways.category, interests);
  const [passports, history, suggestions, identity] = await db.batch([
    db
      .select({
        country_code: schema.memberPassports.countryCode,
        id: schema.documents.id,
        name: schema.documents.name,
        mime: schema.documents.mime,
      })
      .from(schema.memberPassports)
      .leftJoin(
        schema.documents,
        and(
          eq(schema.documents.id, schema.memberPassports.documentId),
          eq(schema.documents.status, 'ready'),
        ),
      )
      .where(eq(schema.memberPassports.userId, user.id))
      .orderBy(schema.memberPassports.countryCode),
    db
      .select({
        id: schema.pathways.id,
        title: schema.pathways.title,
        country: schema.pathways.country,
        category: schema.pathways.category,
        last_viewed: schema.memberPathwayHistory.lastViewed,
      })
      .from(schema.memberPathwayHistory)
      .innerJoin(
        schema.pathways,
        eq(schema.pathways.id, schema.memberPathwayHistory.pathwayId),
      )
      .where(
        and(
          eq(schema.memberPathwayHistory.userId, user.id),
          eq(schema.pathways.published, 1),
          eq(schema.pathways.archived, 0),
        ),
      )
      .orderBy(desc(schema.memberPathwayHistory.lastViewed), schema.pathways.title)
      .limit(12),
    db
      .select({
        id: schema.pathways.id,
        title: schema.pathways.title,
        country: schema.pathways.country,
        category: schema.pathways.category,
        passport_match: passportMatch,
        interest_match: interestMatch,
      })
      .from(schema.pathways)
      .where(
        and(
          eq(schema.pathways.published, 1),
          eq(schema.pathways.archived, 0),
          notInArray(schema.pathways.countryCode, held),
          or(
            eq(schema.pathways.passportCountries, '[]'),
            exists(
              db
                .select({ userId: schema.memberPassports.userId })
                .from(schema.memberPassports)
                .innerJoin(
                  passportItems.source,
                  eq(
                    schema.memberPassports.countryCode,
                    sql<string>`${passportItems.value}`,
                  ),
                )
                .where(eq(schema.memberPassports.userId, user.id)),
            ),
          ),
          notExists(
            db
              .select({ id: schema.plans.id })
              .from(schema.plans)
              .where(
                and(
                  eq(schema.plans.userId, user.id),
                  eq(schema.plans.pathwayId, schema.pathways.id),
                ),
              ),
          ),
          notExists(
            db
              .select({ pathwayId: schema.memberPathwayHistory.pathwayId })
              .from(schema.memberPathwayHistory)
              .where(
                and(
                  eq(schema.memberPathwayHistory.userId, user.id),
                  eq(schema.memberPathwayHistory.pathwayId, schema.pathways.id),
                ),
              ),
          ),
        ),
      )
      .orderBy(
        desc(passportMatch),
        desc(interestMatch),
        desc(schema.pathways.reviewedOn),
        schema.pathways.country,
        schema.pathways.title,
      )
      .limit(4),
    db
      .select({
        name: sql<string>`CASE WHEN ${schema.users.chosenName}=0 AND ${schema.users.googleSub} IS NULL AND ${schema.users.name}=substr(${schema.users.email},1,instr(${schema.users.email},'@')-1) THEN '' ELSE ${schema.users.name} END`.as(
          'name',
        ),
        created_at: schema.users.createdAt,
        photo: sql<
          string | null
        >`CASE WHEN ${exists(db.select({ userId: schema.memberAvatars.userId }).from(schema.memberAvatars).where(eq(schema.memberAvatars.userId, user.id)))} THEN '/api/profile/photo' END`.as(
          'photo',
        ),
        viewed:
          sql<number>`(${db.select({ count: count() }).from(schema.memberPathwayHistory).where(eq(schema.memberPathwayHistory.userId, user.id))})`.as(
            'viewed',
          ),
        files: sql<number>`(${db
          .select({ count: count() })
          .from(schema.documents)
          .where(
            and(
              eq(schema.documents.userId, user.id),
              eq(schema.documents.status, 'ready'),
            ),
          )})`.as('files'),
      })
      .from(schema.users)
      .where(eq(schema.users.id, user.id)),
  ]);
  return json({
    ...identity[0],
    passportFiles: passports,
    passports: passports.map((row) => row.country_code),
    history,
    suggestions,
  });
});
