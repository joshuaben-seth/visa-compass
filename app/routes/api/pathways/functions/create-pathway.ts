import {
  checkedSource,
  readPathwaySubmission,
} from '@/routes/api/pathways/helpers/catalogue.ts';
import { HttpError, json, text } from '@/routes/api/shared/http.ts';
import { endpoint } from '@/routes/api/shared/index.ts';
import { atomicBatch } from '@db/batch.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import type { ResearchEvidence } from '@shared/research.ts';
export const createPathway = endpoint(
  { admin: 'pathways' },
  async ({ request, env }) => {
    let { id, images, values, input, generated, base } = await readPathwaySubmission(
      request,
      env,
      true,
      undefined,
    );

    let research = null;
    if (input.research) {
      const model = text(input.research.model, 180, 'Research model');
      const proofs: Record<string, ResearchEvidence> = {};
      for (const [key, p] of Object.entries(input.research.proofs || {})) {
        if (
          !/^[a-zA-Z0-9_-]{1,50}$/.test(key) ||
          !Number.isInteger(p?.confidence) ||
          p.confidence < 1 ||
          p.confidence > 100
        )
          throw new HttpError(400, 'Invalid research evidence.');
        proofs[key] = {
          source: checkedSource(p.source),
          confidence: p.confidence,
          reason: text(p.reason, 400, 'Evidence'),
          original: text(String(p.original ?? ''), 1500, 'Original value', false),
        };
      }
      research = JSON.stringify({ model, proofs });
    }
    const insert = async (slug: string) =>
      (
        await atomicBatch(database(env.DB), [
          ...images,
          database(env.DB)
            .insert(schema.pathways)
            .values({ ...values, researchEvidence: research, id: slug })
            .onConflictDoNothing({ target: schema.pathways.id }),
        ])
      ).at(-1);
    let result = await insert(id);
    while (generated && !result?.meta.changes) {
      id = base + '-' + crypto.randomUUID().slice(0, 8);
      result = await insert(id);
    }
    if (!result?.meta.changes)
      throw new HttpError(409, 'That pathway slug is already in use.');
    return json({ id }, 201);
  },
);
