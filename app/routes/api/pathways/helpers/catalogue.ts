import { purposes } from '@shared/visa-providers.ts';
import { storePathwayImage } from '@/routes/api/pathways/helpers/images.ts';
import { pathwayPayload } from '@/routes/api/pathways/helpers/payloads.ts';
import { HttpError, text } from '@/routes/api/shared/http.ts';
import { payload } from '@/routes/api/shared/index.ts';
import { atomicBatch } from '@db/batch.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import countryCatalog from '@shared/countries.json';
import { checklistTag } from '@shared/document-tags.ts';
import type { Facts, Pathway, PathwayRecord } from '@shared/domain.ts';
import { passportCountries } from '@shared/passport-countries.ts';
import { factGroups } from '@shared/pathway-facts.ts';
import type { ChecklistItem } from '@shared/types.ts';
import { type Env } from '@workers/env.ts';
import { and, eq, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';

export function listedPassports(value: unknown) {
  const codes = passportCountries(value);
  if (!codes) throw new HttpError(400, 'Choose listed passport countries.');
  return codes;
}

export const categories: string[] = [...purposes];

export function unpack(row: PathwayRecord): Pathway {
  const {
    import_version,
    research_evidence,
    ai_enabled,
    ai_checked_at,
    ai_validated_at,
    ai_validated_revision,
    ai_status,
    ...pathway
  } = row;
  return {
    ...pathway,
    passport_countries: JSON.parse(row.passport_countries || '[]'),
    facts: JSON.parse(row.facts || '{}'),
    published: Boolean(row.published),
    requirements: JSON.parse(row.requirements),
  };
}

export function checkedSource(value: unknown) {
  const source = text(value, 600, 'Official source');
  try {
    const url = new URL(source);
    if (url.protocol === 'https:' && !url.username && !url.password) return url.href;
  } catch {
    // Invalid URL.
  }
  throw new HttpError(400, 'Enter an HTTPS link to the official source.');
}

export function validateFacts(input: Record<string, unknown>): Facts {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new HttpError(400, 'Invalid pathway details.');
  const facts: Facts = {};
  for (const [, fields] of factGroups)
    for (const [key, label, type] of fields) {
      const value = input[key];
      if (value == null || value === '') continue;
      if (Array.isArray(type) || type === 'currency') {
        const options = type === 'currency' ? Intl.supportedValuesOf('currency') : type;
        if (typeof value !== 'string' || !options.includes(value))
          throw new HttpError(400, 'Choose a listed value for ' + label + '.');
        facts[key] = value;
      } else {
        if (
          !/^(?:0|[1-9]\d{0,11})(?:\.\d{1,4})?$/.test(String(value)) ||
          (type === 'integer' && !Number.isInteger(Number(value)))
        )
          throw new HttpError(400, 'Enter a valid number for ' + label + '.');
        facts[key] = Number(value);
      }
    }
  for (const prefix of ['fee', 'funds']) {
    if ((facts[prefix + '_amount'] != null) !== Boolean(facts[prefix + '_currency']))
      throw new HttpError(
        400,
        'Enter both the amount and currency for ' + prefix + '.',
      );
  }
  for (const prefix of ['age', 'processing']) {
    if (facts[prefix + '_min'] > facts[prefix + '_max'])
      throw new HttpError(400, 'The upper limit must be at least the lower limit.');
  }
  return facts;
}

export async function readPathwaySubmission(
  request: Request,
  env: Env,
  creating: boolean,
  pathwayId?: string,
) {
  const input = await payload(request, pathwayPayload, 850_000);
  const title = text(input.title, 100, 'Pathway title');
  const stem = title
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 58)
    .replace(/^-|-$/g, '');
  const generated = creating && input.id == null;
  const base = stem.length >= 3 ? stem : 'pathway' + (stem ? '-' + stem : '');
  let id = creating ? (generated ? base : text(input.id, 70, 'Slug')) : pathwayId;
  if (!id || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id) || id.length < 3) {
    throw new HttpError(
      400,
      'Use at least 3 lower-case letters or digits separated by hyphens for the slug.',
    );
  }
  const old = generated
    ? null
    : await database(env.DB)
        .select({
          published: schema.pathways.published,
          revision: schema.pathways.revision,
          archived: schema.pathways.archived,
          facts: schema.pathways.facts,
          image_id: schema.pathways.imageId,
          passport_countries: schema.pathways.passportCountries,
          requirements: schema.pathways.requirements,
        })
        .from(schema.pathways)
        .where(eq(schema.pathways.id, id))
        .get();
  if (creating && old) throw new HttpError(409, 'That pathway slug is already in use.');
  if (!creating && !old) throw new HttpError(404, 'Pathway not found.');
  if (old?.archived)
    throw new HttpError(409, 'Restore the archived pathway before editing.');
  if (old && input.revision !== old.revision)
    throw new HttpError(409, 'This pathway has changed. Reload it before saving.');
  if (!categories.includes(input.category))
    throw new HttpError(400, 'Choose a pathway category.');
  const countryCode = text(input.country_code, 2, 'Country code').toUpperCase();
  if (!/^[A-Z]{2}$/.test(countryCode))
    throw new HttpError(400, 'Use a two-letter country code.');
  const country =
    countryCatalog.find((country) => country.code === countryCode) ||
    (await database(env.DB)
      .select({ name: schema.countries.name })
      .from(schema.countries)
      .where(eq(schema.countries.code, countryCode))
      .get());
  if (!country) throw new HttpError(400, 'Choose a country from the list.');
  if (
    !Array.isArray(input.requirements) ||
    (input.published === true && !input.requirements.length) ||
    input.requirements.length > 15
  ) {
    throw new HttpError(400, 'Add between 1 and 15 checklist items.');
  }
  const eligible = listedPassports(
    input.passport_countries === undefined
      ? JSON.parse(old?.passport_countries || '[]')
      : input.passport_countries,
  );
  const previousSteps = JSON.parse(old?.requirements || '[]') as ChecklistItem[];
  const requirements = input.requirements.map((item) => {
    const id = text(item?.id, 50, 'Checklist item ID');
    if (!/^[a-z0-9-]+$/.test(id))
      throw new HttpError(
        400,
        'Checklist IDs can use lower-case letters, digits, and hyphens.',
      );
    const previous = previousSteps.find((step) => step.id === id);
    const scope = listedPassports(
      item.passport_countries === undefined
        ? previous?.passport_countries || []
        : item.passport_countries,
    );
    if (eligible.length && scope.some((code) => !eligible.includes(code)))
      throw new HttpError(
        400,
        'Step passport countries must be eligible for the pathway.',
      );
    return {
      id,
      passport_countries: scope,
      label: text(item.label, 100, 'Checklist label'),
      detail: text(item.detail, 500, 'Checklist guidance'),
      documentTag: checklistTag(item),
      document: item.document === true,
      ...(item.source ? { source: checkedSource(item.source) } : {}),
    };
  });
  if (new Set(requirements.map((item) => item.id)).size !== requirements.length)
    throw new HttpError(400, 'Checklist item IDs must be unique.');
  const published = input.published === true ? 1 : 0;
  const reviewed = text(input.reviewed_on, 10, 'Source review date');
  const parsed = new Date(reviewed);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(reviewed) ||
    Number.isNaN(parsed.valueOf()) ||
    parsed.toISOString().slice(0, 10) !== reviewed ||
    parsed > new Date()
  )
    throw new HttpError(400, 'Enter a valid source review date.');
  const values = {
    country: country.name,
    countryCode: countryCode,
    title: title,
    category: input.category,
    summary: text(input.summary, 400, 'Summary'),
    eligibility: text(input.eligibility, 1200, 'Eligibility'),
    requirements: JSON.stringify(requirements),
    source: checkedSource(input.source),
    fees: text(input.fees ?? '', 300, 'Fee notes', false),
    timing: text(input.timing ?? '', 300, 'Processing time', false),
    published: published,
    reviewedOn: reviewed,
    aiEnabled: 0,
    facts: JSON.stringify(validateFacts(input.facts ?? JSON.parse(old?.facts || '{}'))),
    imageId: old?.image_id ?? null,
    passportCountries: JSON.stringify(eligible),
  };
  let imageId = old?.image_id ?? null;
  const images = [];
  if (input.card_image != null) {
    const encoded = input.card_image;
    if (typeof encoded !== 'string' || encoded.length > 680000)
      throw new HttpError(400, 'Choose a smaller card image.');
    let bytes;
    try {
      bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
    } catch {
      throw new HttpError(400, 'Invalid card image.');
    }
    if (
      bytes[0] !== 255 ||
      bytes[1] !== 216 ||
      bytes[2] !== 255 ||
      bytes.at(-2) !== 255 ||
      bytes.at(-1) !== 217
    )
      throw new HttpError(400, 'Choose a valid JPEG card image.');
    imageId = Array.from(
      new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
      (n) => n.toString(16).padStart(2, '0'),
    ).join('');
    await storePathwayImage(env, imageId, bytes);
    images.push(
      database(env.DB)
        .insert(schema.pathwayImages)
        .values({ id: imageId, content: sql`X''` })
        .onConflictDoNothing(),
    );
  }
  values.imageId = imageId;

  return { id, old, images, values, input, generated, base };
}

export async function changePathwayArchive(env: Env, id: string, archived: number) {
  const record = await database(env.DB)
    .select({
      published: schema.pathways.published,
      archived: schema.pathways.archived,
      revision: schema.pathways.revision,
    })
    .from(schema.pathways)
    .where(eq(schema.pathways.id, id))
    .get();
  if (!record || record.archived === archived)
    throw new HttpError(409, 'The archive status already changed.');
  const messages: BatchItem<'sqlite'>[] = [];
  if (record.published)
    messages.push(
      database(env.DB)
        .insert(schema.pathwayUpdates)
        .select(
          database(env.DB)
            .select({
              id: sql<string>`${crypto.randomUUID()}`.as('id'),
              pathwayId: sql<string>`${schema.pathways.id}`.as('pathwayId'),
              revision: sql<number>`${schema.pathways.revision}+1`.as('revision'),
              note: sql<string>`${'This pathway was removed from the directory. Check the official source before using your saved checklist.'}`.as(
                'note',
              ),
              createdAt:
                sql<string>`${schema.pathwayUpdates.createdAt.default ?? null}`.as(
                  'createdAt',
                ),
            })
            .from(schema.pathways)
            .where(
              and(
                eq(schema.pathways.id, id),
                eq(schema.pathways.revision, record.revision),
              ),
            ),
        ),
    );
  messages.push(
    database(env.DB)
      .update(schema.pathways)
      .set({
        archived: archived,
        publicationReview: null,
        editorOverride: schema.pathways.imported,
        published: 0,
        revision: sql`${schema.pathways.revision}+1`,
      })
      .where(
        and(eq(schema.pathways.id, id), eq(schema.pathways.revision, record.revision)),
      ),
  );
  const result = await atomicBatch(database(env.DB), messages);
  if (!result.at(-1).meta.changes)
    throw new HttpError(409, 'The pathway changed. Reload it and try again.');
}
