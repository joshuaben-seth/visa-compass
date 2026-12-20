import { database } from '@db/client.ts';
import { directoryVersion, enabledCountries } from '@db/schema.ts';
import { endpoint, payload } from '@/routes/api/shared/index.ts';
import countries from '@shared/countries.json';
import { z } from 'zod';

const selection = z.object({
  codes: z
    .array(z.enum(countries.map((country) => country.code)))
    .max(countries.length),
});

export const updateEnabledCountries = endpoint(
  { admin: 'pathways' },
  async ({ request, env }) => {
    const input = await payload(request, selection);
    const rows = [...new Set(input.codes)].map((code) => ({ code }));
    const db = database(env.DB);
    const inserts = [];
    // Keep each statement below D1's parameter limit.
    for (let offset = 0; offset < rows.length; offset += 80) {
      inserts.push(db.insert(enabledCountries).values(rows.slice(offset, offset + 80)));
    }
    await db.batch([
      db.delete(enabledCountries),
      ...inserts,
      db.update(directoryVersion).set({ token: crypto.randomUUID() }),
    ]);
    return { enabled: rows.length };
  },
);
