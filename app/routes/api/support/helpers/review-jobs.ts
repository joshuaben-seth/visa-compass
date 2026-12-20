import { database } from '@db/client.ts';
import { reviewJobs, visaProviders } from '@db/schema.ts';
import {
  Opaige,
  reviewPDF,
  reviewResult,
} from '@/routes/api/providers/helpers/opaige.ts';
import { HttpError } from '@/routes/api/shared/http.ts';
import type { ServiceSelection } from '@shared/domain.ts';
import type { OpaigeResponse, ReviewPage } from '@shared/provider-types.ts';
import { providerDefinitions } from '@shared/visa-providers.ts';
import type { Env } from '@workers/env.ts';
import { and, eq } from 'drizzle-orm';

export async function reviewProviders(env: Env) {
  if (!env.OPAIGE_API_KEY) return [];
  const rows = await database(env.DB)
    .select({ id: visaProviders.id, purposes: visaProviders.purposes })
    .from(visaProviders)
    .where(eq(visaProviders.enabled, 1));
  return rows
    .filter(
      ({ id }) =>
        id === 'opaige' &&
        providerDefinitions[id].capabilities.includes('Document review'),
    )
    .map(({ id, purposes }) => ({ id, purposes, name: providerDefinitions[id].name }));
}

export async function saveJobResponse(
  env: Env,
  id: string,
  data: OpaigeResponse,
  pages: ReviewPage[],
) {
  const pending = ['queued', 'pending', 'processing'].includes(data.status ?? '');
  if (!data.id) throw new HttpError(502, 'The provider did not return a job ID.');
  const failed = ['failed', 'cancelled', 'error'].includes(data.status ?? '');
  const report = pending || failed ? null : reviewResult(data, pages);
  await database(env.DB)
    .update(reviewJobs)
    .set({
      state: pending ? 'pending' : failed ? 'failed' : 'complete',
      remoteId: data.id,
      pages: pending ? pages : null,
      report,
    })
    .where(and(eq(reviewJobs.id, id), eq(reviewJobs.state, 'pending')));
}

export async function sendReviewJob(
  env: Env,
  reviewId: string,
  userId: string,
  requestedBy: string,
  provider: string,
  selection: ServiceSelection,
) {
  if (!selection.providerConsent || !selection.from || !selection.purpose)
    throw new HttpError(409, 'This customer requested a human review only.');
  if (
    !(await reviewProviders(env)).some(
      (item) =>
        item.id === provider && item.purposes.includes(selection.category ?? ''),
    )
  )
    throw new HttpError(409, 'This provider is unavailable.');
  const pdf = await reviewPDF(env, userId, selection.files);
  const id = crypto.randomUUID();
  const db = database(env.DB);
  await db.insert(reviewJobs).values({
    id,
    reviewId,
    requestedBy,
    provider,
    state: 'pending',
    createdAt: Date.now(),
  });
  try {
    const response = await new Opaige(env).review(id, selection, pdf.data);
    await saveJobResponse(env, id, response, pdf.pages);
  } catch {
    await db.update(reviewJobs).set({ state: 'failed' }).where(eq(reviewJobs.id, id));
    throw new HttpError(
      502,
      'The provider check failed. You can still complete the human review.',
    );
  }
  return { id };
}
