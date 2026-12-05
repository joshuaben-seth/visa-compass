import { database } from '@db/client.ts';
import { policyAcceptances } from '@db/identity.ts';
import { type Env } from '@workers/env.ts';
import { eq } from 'drizzle-orm';

export const versions: Record<string, string> = { cookies: '1', terms: '1' };

export async function policyState(env: Env, subject: string) {
  const records = await database(env.DB)
    .select({ policy: policyAcceptances.policy, version: policyAcceptances.version })
    .from(policyAcceptances)
    .where(eq(policyAcceptances.subject, subject));
  const pending = Object.keys(versions).filter(
    (key) =>
      !records.some((row) => row.policy === key && row.version === versions[key]),
  );
  return { versions, pending };
}
