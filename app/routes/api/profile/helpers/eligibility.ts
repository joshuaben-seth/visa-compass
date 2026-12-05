import {
  conditionalRules,
  estimateCharges,
} from '@/routes/api/profile/helpers/conditions.ts';
import { HttpError, json } from '@/routes/api/shared/http.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import countries from '@shared/countries.json';
import type { ProfileAnswers, VisaRecord } from '@shared/domain.ts';
import type { Member } from '@shared/types.ts';
import type { Env } from '@workers/env.ts';
import { asc, eq } from 'drizzle-orm';

const fields = {
  age: [0, 125],
  stayDays: [1, 3650],
  dependants: [0, 50],
  points: [0, 1000],
};

const choices = ['sponsorship', 'offer', 'admission'];

const codes = new Set(countries.map((c) => c.code));

export function profileAnswers(input: Record<string, unknown>) {
  const out: ProfileAnswers = {};
  for (const [key, [min, max]] of Object.entries(fields)) {
    if (input[key] == null || input[key] === '') continue;
    const n = Number(input[key]);
    if (!Number.isInteger(n) || n < min || n > max)
      throw new HttpError(400, 'Check the value for ' + key + '.');
    out[key] = n;
  }
  if (
    [
      'tourism',
      'business_visitor',
      'family_visit',
      'study',
      'employment',
      'digital_nomad',
      'transit',
    ].includes(String(input.tripPurpose))
  )
    out.tripPurpose = String(input.tripPurpose);
  if (input.residence) {
    if (!codes.has(String(input.residence)))
      throw new HttpError(400, 'Choose your country of residence.');
    out.residence = String(input.residence);
  }
  for (const k of choices)
    if (['Yes', 'No'].includes(String(input[k]))) out[k] = String(input[k]);
  return out;
}

export function evaluateVisa(
  pathway: Pick<VisaRecord, 'facts' | 'passports'> &
    Partial<Pick<VisaRecord, 'rules' | 'feeLines' | 'residences'>>,
  profile: ProfileAnswers,
  passports: string[],
) {
  const facts = pathway.facts || {};
  const conditions: { label: string; state: string }[] = [];
  function check<Value>(
    label: string,
    actual: Value | null | undefined,
    matches: (actual: Value) => boolean,
  ) {
    conditions.push({
      label,
      state: actual == null ? 'unknown' : matches(actual) ? 'met' : 'unmet',
    });
  }
  const eligibility = pathway.passports || [];
  check(
    'Passport nationality',
    eligibility.length && passports.length ? passports : null,
    (v) => v.some((p) => eligibility.includes(p)),
  );
  for (const [key, field, label, min] of [
    ['age_min', 'age', 'Minimum age', true],
    ['age_max', 'age', 'Maximum age', false],
    ['points', 'points', 'Minimum points', true],
    ['max_stay_days', 'stayDays', 'Maximum stay in days', false],
    ['max_dependants', 'dependants', 'Maximum dependants', false],
  ] as const)
    if (facts[key] != null)
      check(label + ' (' + facts[key] + ')', profile[field], (v) =>
        min ? Number(v) >= Number(facts[key]) : Number(v) <= Number(facts[key]),
      );
  for (const [key, label] of [
    ['offer', 'Job offer'],
    ['sponsorship', 'Sponsorship'],
    ['admission', 'Admission'],
  ]) {
    if (facts[key] === 'Yes') check(label, profile[key], (v) => v === 'Yes');
    if (facts[key] === 'Conditional') check(label, null, () => false);
  }
  if (pathway.residences?.length)
    check(
      'Country of residence',
      profile.residence,
      (v) => pathway.residences?.includes(String(v)) === true,
    );
  conditions.push(...conditionalRules(pathway.rules, profile));
  return {
    estimate: estimateCharges(pathway.feeLines, profile),
    conditions,
    state: conditions.some((c) => c.state === 'unmet')
      ? 'Does not match'
      : conditions.some((c) => c.state === 'unknown')
        ? 'More information needed'
        : 'Matches listed conditions',
  };
}

export async function calculateProfileMatches(env: Env, user: Member) {
  const [saved, passportRows, paths, sources] = await Promise.all([
    database(env.DB)
      .select({ answers: schema.eligibilityProfiles.answers })
      .from(schema.eligibilityProfiles)
      .where(eq(schema.eligibilityProfiles.userId, user.id))
      .get(),
    database(env.DB)
      .select({ country_code: schema.memberPassports.countryCode })
      .from(schema.memberPassports)
      .where(eq(schema.memberPassports.userId, user.id))
      .all(),
    database(env.DB)
      .select({
        id: schema.visiblePathways.id,
        title: schema.visiblePathways.title,
        country: schema.visiblePathways.country,
        eligibility: schema.visiblePathways.eligibility,
        facts: schema.visiblePathways.facts,
        passport_countries: schema.visiblePathways.passportCountries,
        imported: schema.visiblePathways.imported,
        editor_override: schema.visiblePathways.editorOverride,
      })
      .from(schema.visiblePathways)
      .orderBy(asc(schema.visiblePathways.country), asc(schema.visiblePathways.title))
      .all(),
    database(env.DB)
      .select({
        pathway_id: schema.currentVisaSources.pathwayId,
        payload: schema.currentVisaSources.payload,
      })
      .from(schema.currentVisaSources)
      .where(eq(schema.currentVisaSources.enabled, 1))
      .all(),
  ]);
  const answers = JSON.parse(saved?.answers || '{}');
  const passports = passportRows.map((p) => p.country_code);
  const byPath = new Map<string, VisaRecord[]>();
  for (const row of sources)
    byPath.set(row.pathway_id, [
      ...(byPath.get(row.pathway_id) || []),
      JSON.parse(row.payload) as VisaRecord,
    ]);
  const matches = paths.flatMap((p) => {
    if (p.imported && !byPath.has(p.id)) return [];
    const variants: Pick<
      VisaRecord,
      'facts' | 'passports' | 'rules' | 'feeLines' | 'residences'
    >[] =
      p.imported && !p.editor_override
        ? byPath.get(p.id) || []
        : [
            {
              feeLines: [],
              residences: [],
              facts: JSON.parse(p.facts),
              passports: JSON.parse(p.passport_countries),
              rules: p.eligibility
                ? [
                    {
                      label:
                        'Confirm the remaining eligibility requirements with the issuing authority.',
                    },
                  ]
                : [],
            },
          ];
    if (!variants.length) return [];
    const scores = variants.map((v) => evaluateVisa(v, answers, passports));
    const factsBySource = new Map();
    for (const v of variants)
      for (const [key, value] of Object.entries(v.facts || {})) {
        if (
          ![
            'age_min',
            'age_max',
            'offer',
            'sponsorship',
            'admission',
            'points',
          ].includes(key)
        )
          continue;
        const condition = JSON.stringify([
          key,
          [...(v.passports || [])].sort(),
          [...(v.residences || [])].sort(),
        ]);
        const prior = factsBySource.get(condition);
        if (prior != null && prior !== value)
          return [
            {
              id: p.id,
              title: p.title,
              country: p.country,
              state: 'More information needed',
              conditions: [
                {
                  label:
                    'Sources disagree. The issuing authority needs to confirm this condition.',
                  state: 'unknown',
                },
              ],
              estimate: { totals: {}, missing: [] },
            },
          ];
        factsBySource.set(condition, value);
      }
    const best =
      scores.find((s) => s.state === 'Matches listed conditions') ??
      scores.find((s) => s.state === 'More information needed') ??
      scores[0];
    return [{ id: p.id, title: p.title, country: p.country, ...best }];
  });
  return json({ answers, matches });
}
