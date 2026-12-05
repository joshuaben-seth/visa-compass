import { conditionalRules, estimateCharges } from './visa-conditions.ts';
import { body, first, HttpError, json, rows, write } from './http.ts';
import countries from './countries.json' with { type: 'json' };
const fields = { age: [0, 125], stayDays: [1, 3650], dependants: [0, 50], points: [0, 1000] };
const choices = ['sponsorship', 'offer', 'admission'];
const codes = new Set(countries.map((c) => c.code));
export function profileAnswers(input) {
  const out: Record<string, unknown> = {};
  for (const [key, [min, max]] of Object.entries(fields)) {
    if (input[key] == null || input[key] === '') continue;
    const n = Number(input[key]);
    if (!Number.isInteger(n) || n < min || n > max) throw new HttpError(400, 'Check the value for ' + key + '.');
    out[key] = n;
  }
  if (
    ['tourism', 'business_visitor', 'family_visit', 'study', 'employment', 'transit'].includes(input.tripPurpose)
  )
    out.tripPurpose = input.tripPurpose;
  if (input.residence) {
    if (!codes.has(input.residence)) throw new HttpError(400, 'Choose your country of residence.');
    out.residence = input.residence;
  }
  for (const k of choices) if (['Yes', 'No'].includes(input[k])) out[k] = input[k];
  return out;
}
export function evaluateVisa(pathway, profile, passports: string[]) {
  const facts = pathway.facts || {};
  const conditions: { label: string; state: string }[] = [];
  function check(label, actual, matches) {
    conditions.push({ label, state: actual == null ? 'unknown' : matches(actual) ? 'met' : 'unmet' });
  }
  const eligibility = pathway.passports || [];
  check('Passport nationality', eligibility.length && passports.length ? passports : null, (v) =>
    v.some((p) => eligibility.includes(p)),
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
        min ? v >= Number(facts[key]) : v <= Number(facts[key]),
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
    check('Country of residence', profile.residence, (v) => pathway.residences.includes(v));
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
export async function localMatches(request, env, user) {
  if (request.method === 'PUT') {
    await write(
      env.DB,
      'INSERT INTO eligibility_profiles VALUES (?,?) ON CONFLICT(user_id) DO UPDATE SET answers=excluded.answers',
      user.id,
      JSON.stringify(profileAnswers(await body(request))),
    );
  } else if (request.method !== 'GET') throw new HttpError(405, 'Unsupported action.');
  const [saved, passportRows, paths, sources] = await Promise.all([
    first(env.DB, 'SELECT answers FROM eligibility_profiles WHERE user_id=?', user.id),
    rows(env.DB, 'SELECT country_code FROM member_passports WHERE user_id=?', user.id),
    rows(
      env.DB,
      'SELECT id,title,country,eligibility,facts,passport_countries,imported,editor_override FROM visible_pathways ORDER BY country,title',
    ),
    rows(env.DB, 'SELECT pathway_id,payload FROM current_visa_sources WHERE enabled=1'),
  ]);
  const answers = JSON.parse(saved?.answers || '{}'),
    passports = passportRows.map((p) => p.country_code);
  const byPath = new Map<string, any[]>();
  for (const row of sources)
    byPath.set(row.pathway_id, [...(byPath.get(row.pathway_id) || []), JSON.parse(row.payload)]);
  const matches = paths.flatMap((p) => {
    if (p.imported && !byPath.has(p.id)) return [];
    const variants =
      p.imported && !p.editor_override
        ? byPath.get(p.id) || []
        : [
            {
              facts: JSON.parse(p.facts),
              passports: JSON.parse(p.passport_countries),
              rules: p.eligibility
                ? [{ label: 'Confirm the remaining eligibility requirements with the issuing authority.' }]
                : [],
            },
          ];
    if (!variants.length) return [];
    const scores = variants.map((v) => evaluateVisa(v, answers, passports));
    const factsBySource = new Map();
    for (const v of variants)
      for (const [key, value] of Object.entries(v.facts || {})) {
        if (!['age_min', 'age_max', 'offer', 'sponsorship', 'admission', 'points'].includes(key)) continue;
        const condition = JSON.stringify([key, [...(v.passports || [])].sort(), [...(v.residences || [])].sort()]);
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
                  label: 'Sources disagree. The issuing authority needs to confirm this condition.',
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
