import { database } from '@db/client.ts';
import { enabledCountries } from '@db/schema.ts';

export async function enabledCodes(binding: D1Database) {
  const rows = await database(binding).select().from(enabledCountries);
  return new Set(rows.map((row) => row.code));
}
