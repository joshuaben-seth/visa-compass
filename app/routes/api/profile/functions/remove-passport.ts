import { HttpError, json } from '@/routes/api/shared/http.ts';
import { endpoint } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import { memberPassports } from '@db/identity.ts';
import countries from '@shared/countries.json';
import { and, eq } from 'drizzle-orm';
export const removePassport = endpoint(
  { member: true },
  async ({ env, params, user }) => {
    const code = params.country ?? '';

    if (!countries.some((country) => country.code === code))
      throw new HttpError(400, 'Choose a listed issuing country.');

    await database(env.DB)
      .delete(memberPassports)
      .where(
        and(eq(memberPassports.userId, user.id), eq(memberPassports.countryCode, code)),
      );
    return json({ saved: true });
  },
);
