import {
  categories,
  cleanValue,
  evidence,
  fieldTypes,
  pathScope,
  search,
  sourceURL,
  stepScope,
  validateModel,
} from '@/routes/api/research/helpers/official-sources.ts';
import { detailPayload } from '@/routes/api/research/helpers/payloads.ts';
import { HttpError, json } from '@/routes/api/shared/http.ts';
import { endpoint, payload } from '@/routes/api/shared/index.ts';
import countries from '@shared/countries.json';
import { documentTags } from '@shared/document-tags.ts';
import { passportCountries } from '@shared/passport-countries.ts';
import { factGroups } from '@shared/pathway-facts.ts';
import { researchSections } from '@shared/research-sections.ts';
import type { ResearchEvidence } from '@shared/research.ts';
import type { Env } from '@workers/env.ts';
export async function fetchPathwayResearch(request: Request, env: Env) {
  if (!env.OPENROUTER_API_KEY)
    throw new HttpError(503, 'Configure OPENROUTER_API_KEY to run research.');
  const input = await payload(request, detailPayload);
  const country = countries.find((c) => c.code === input.country);
  if (!country) throw new HttpError(400, 'Choose a valid destination country.');
  validateModel(input.model);

  const title = cleanValue('title', input.title);
  const source = sourceURL(input.source);
  if (!title || !source) throw new HttpError(400, 'Choose a discovered pathway.');
  const section = researchSections.find((s) => s.id === input.section);
  if (input.section !== undefined && !section)
    throw new HttpError(400, 'Unknown research section.');
  const descriptions = Object.fromEntries(
    factGroups.flatMap(([, fields]) =>
      fields.map(([key, label, type]) => [key, { label, type }]),
    ),
  );
  Object.assign(descriptions, {
    passport_countries: pathScope,
    category: categories,
    summary: 'English, max 400 characters',
    eligibility: 'English, include exceptions, max 1200 characters',
    fees: 'Fee exceptions, max 300 characters',
    timing: 'Processing notes, max 300 characters',
  });
  const requested = section ? [...section.fields, section.notes].filter(Boolean) : [];
  const scoped: Record<string, unknown> = {
    country: country.name,
    title,
    source,
    section: section?.label,
    task: 'Research only this section for this exact pathway. Follow relevant official guidance, including linked fee schedules and application instructions. Each fields entry has value, source (exact cited https URL), reason and confidence (integer 1 to 100). Return {language,fields,steps}. For an explicitly inapplicable metric return value:null and inapplicable:true with specific cited evidence. Omit unknowns. Never interpret silence as a negative.',
    fields: Object.fromEntries(
      requested
        .filter((key): key is string => typeof key === 'string')
        .filter((key) => descriptions[key])
        .map((key) => [key, descriptions[key]]),
    ),
  };
  if (section?.id === 'checklist')
    Object.assign(scoped, {
      steps:
        'Find the official application checklist and submission procedure. Return ordered, actionable steps with label (max 100 characters), detail (max 500), source, reason, confidence, document (boolean) and documentTag (matching key or null). Include every distinct required preparation step up to 15. Return an empty fields object.' +
        stepScope,
      documentTags,
    });
  if (section?.id === 'publication')
    scoped.fields = {
      source:
        'Verify the official page still describes this available pathway. Return its exact cited URL as the value.',
      source_published_on:
        'YYYY-MM-DD only if the authority explicitly provides a publication date for this page. Omit if undated.',
    };
  if (Array.isArray(input.missing))
    scoped.prioritize = requested.filter((key) => input.missing?.includes(key ?? ''));
  const { data, sources } = await search(
    env,
    input.model,
    JSON.stringify(
      section
        ? scoped
        : {
            task: 'Research this individual pathway using live official sources. Return an object with fields and steps. Each fields entry must have value, source (exact cited URL), reason (specific supporting evidence), confidence (your integer estimate 1 to 100). Each steps entry must have label, detail, source, reason, confidence. Omit unsupported values, ambiguous numeric limits, conditional fees without a representative base amount, and all placeholders. Processing is in days and stay in months. Do not set a human review date or publish.',
            country: country.name,
            title,
            source,
            fields: {
              passport_countries: pathScope,
              summary: 'max 400 characters',
              eligibility: 'max 1200, include exceptions',
              category: categories,
              fees: 'max 300, fee notes',
              timing: 'max 300, processing notes',
              ...Object.fromEntries(fieldTypes),
            },
            steps:
              'Up to 15 concrete preparation steps. For each step include document (true only when the cited official source calls for documentary evidence) and documentTag (one listed key matching that evidence, otherwise null). Explain the requirement in the cited reason. Separate different documents into separate steps when practical.' +
              stepScope,
            documentTags,
          },
    ),
  );
  if (
    !data ||
    typeof data.fields !== 'object' ||
    Array.isArray(data.fields) ||
    !data.fields
  )
    throw new HttpError(502, 'The model returned an invalid pathway.');
  const values: Record<string, unknown> = {};
  const facts: Record<string, string | number> = {};
  const proofs: Record<string, ResearchEvidence> = {};
  const exemptions: Record<string, boolean> = {};
  for (const [key, entry] of Object.entries(data.fields)) {
    const proof = evidence(entry, sources);
    if (section?.id === 'publication' && proof) {
      if (key === 'source' && sourceURL(entry.value) === proof.source) {
        values.source = proof.source;
        values.reviewed_on = new Date().toISOString().slice(0, 10);
        proofs.source = { ...proof, original: proof.source };
      }
      if (
        key === 'source_published_on' &&
        typeof entry.value === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(entry.value) &&
        !Number.isNaN(Date.parse(entry.value)) &&
        new Date(entry.value).toISOString().startsWith(entry.value) &&
        Date.parse(entry.value) <= Date.now()
      )
        proofs.source_published_on = { ...proof, original: entry.value };
      continue;
    }
    if (section && !requested.includes(key)) continue;
    if (
      proof &&
      section &&
      fieldTypes.has(key) &&
      entry.inapplicable === true &&
      entry.value === null
    ) {
      exemptions[key] = true;
      proofs[key] = { ...proof, original: 'Not applicable' };
      continue;
    }
    const value = cleanValue(key, entry?.value);
    if (!proof || value === undefined || key === 'title') continue;
    if (fieldTypes.has(key)) {
      if (typeof value === 'string' || typeof value === 'number') facts[key] = value;
    } else values[key] = value;
    proofs[key] = { ...proof, original: String(value) };
  }
  const requirements = [];
  for (const step of (!section || section.id === 'checklist') &&
  Array.isArray(data.steps)
    ? data.steps
    : []) {
    const proof = evidence(step, sources);
    if (
      !proof ||
      typeof step.label !== 'string' ||
      !step.label.trim() ||
      step.label.length > 100 ||
      typeof step.detail !== 'string' ||
      !step.detail.trim() ||
      step.detail.length > 500
    )
      continue;
    const id = crypto.randomUUID();
    const document = step.document === true;
    const documentTag =
      document &&
      typeof step.documentTag === 'string' &&
      Object.hasOwn(documentTags, step.documentTag)
        ? step.documentTag
        : null;
    const scope = passportCountries(
      step.passport_countries === undefined ? [] : step.passport_countries,
    );
    if (!scope)
      throw new HttpError(
        502,
        'Research returned invalid passport countries for a checklist step.',
      );
    requirements.push({
      id,
      passport_countries: scope,
      label: step.label,
      detail: step.detail,
      document,
      documentTag,
    });
    proofs[id] = { ...proof, original: step.label + ' · ' + step.detail };
    if (requirements.length === 15) break;
  }
  return json({
    values: {
      ...values,
      facts,
      ...(!section || requirements.length ? { requirements } : {}),
    },
    proofs,
    exemptions,
  });
}
export const researchPathwayDetails = endpoint(
  { admin: 'research' },
  async ({ request, env }) => fetchPathwayResearch(request, env),
);
