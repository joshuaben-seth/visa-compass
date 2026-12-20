import { openPathway } from '@/routes/api/billing/helpers/access.ts';
import { reviewPreview } from '@/routes/api/providers/helpers/pricing.ts';
import { hasPreparationChecklist } from '@shared/preparation.ts';
import { json } from '@/routes/api/shared/http.ts';
import { endpoint, identifier } from '@/routes/api/shared/request.ts';

export const openPathwayDetails = endpoint(
  { policyExempt: true },
  async ({ env, params, user, guest, subject }) => {
    const { pathway } = await openPathway(
      env,
      user,
      identifier(params.pathwayId, 'pathway'),
      { subject, visitor: 'visitor:' + guest.id },
    );
    const review =
      hasPreparationChecklist(pathway) && !pathway.informationOnly
        ? await reviewPreview(env)
        : null;
    return json({ pathway, review });
  },
);
