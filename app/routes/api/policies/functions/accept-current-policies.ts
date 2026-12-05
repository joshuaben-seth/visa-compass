import { policyState, versions } from '@/routes/api/policies/helpers/policy-state.ts';
import { HttpError, json } from '@/routes/api/shared/http.ts';
import { endpoint, payload } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import { policyAcceptances } from '@db/identity.ts';
import { z } from 'zod';
const requestSchema = z.object({ accepted: z.record(z.string(), z.string()) });
export const acceptCurrentPolicies = endpoint(
  { policyExempt: true },
  async ({ request, env, user, guest, subject }) => {
    const guestCookie = !user && guest.cookie;

    const { accepted } = await payload(request, requestSchema);
    if (
      !accepted ||
      typeof accepted !== 'object' ||
      !Object.keys(accepted).length ||
      Object.entries(accepted).some(
        ([key, value]) => !Object.hasOwn(versions, key) || versions[key] !== value,
      )
    )
      throw new HttpError(400, 'Review the current notices and confirm your choices.');
    await database(env.DB)
      .insert(policyAcceptances)
      .values(
        Object.entries(accepted).map(([policy, version]) => ({
          subject,
          policy,
          version: String(version),
        })),
      )
      .onConflictDoNothing();
    const response = json(await policyState(env, subject));
    if (guestCookie) response.headers.set('Set-Cookie', guestCookie);
    return response;
  },
);
