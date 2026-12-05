import { minor, decimal } from './service-money.ts';
const fields = {
  tripPurpose: 'purpose',
  age: 'years',
  stayDays: 'days',
  dependants: 'people',
  residence: 'country',
  points: 'points',
  sponsorship: 'answer',
  offer: 'answer',
  admission: 'answer',
};
function applies(rule, profile) {
  const fact = profile[rule.field];
  if (fact == null || fact === '') return 'unknown';
  if (fields[rule.field] !== rule.unit) return 'unknown';
  if (rule.op === 'in' && Array.isArray(rule.value)) return rule.value.includes(fact) ? 'met' : 'unmet';
  if (rule.op === 'eq') return fact === rule.value ? 'met' : 'unmet';
  if (typeof fact !== 'number' || typeof rule.value !== 'number') return 'unknown';
  if (rule.op === 'gte') return fact >= rule.value ? 'met' : 'unmet';
  if (rule.op === 'lte') return fact <= rule.value ? 'met' : 'unmet';
  return 'unknown';
}
export function conditionalRules(raw, profile, today = new Date().toISOString().slice(0, 10)) {
  return (Array.isArray(raw) ? raw : [])
    .filter((r) => r && !(r.effective_from > today || (r.expires_at && r.expires_at.slice(0, 10) < today)))
    .map((r) => {
      let state = 'unknown';
      if (
        (r.source?.startsWith?.('https://') || r.providerSource === 'sherpa') &&
        Object.hasOwn(fields, r.field) &&
        Array.isArray(r.exceptions ?? [])
      ) {
        const exceptions = (r.exceptions || []).map((e) => applies(e, profile));
        state = exceptions.includes('met')
          ? 'met'
          : exceptions.includes('unknown')
            ? 'unknown'
            : applies(r, profile);
      }
      return { label: String(r.label || r.field || 'Additional requirement'), state };
    });
}
export function estimateCharges(lines, profile) {
  const totals: Record<string, number> = {},
    missing: string[] = [];
  for (const f of Array.isArray(lines) ? lines : []) {
    if (f.kind === 'proof_of_funds' || f.optional === true) continue;
    const parties =
      f.basis === 'per_application' || f.basis === 'main_applicant'
        ? 1
        : f.basis === 'per_dependant'
          ? profile.dependants
          : f.basis === 'per_person' && profile.dependants != null
            ? 1 + profile.dependants
            : null;
    const conditions = conditionalRules(f.conditions, profile);
    if (conditions.some((c) => c.state === 'unmet')) continue;
    if (
      parties == null ||
      f.amount == null ||
      !Number.isFinite(Number(f.amount)) ||
      Number(f.amount) < 0 ||
      !/^[A-Z]{3}$/.test(f.currency) ||
      conditions.some((c) => c.state === 'unknown') ||
      (f.conditions != null && !Array.isArray(f.conditions))
    ) {
      missing.push(String(f.label || 'Required charge'));
      continue;
    }
    try {
      totals[f.currency] = Number(
        decimal(minor(totals[f.currency] || '0', f.currency) + minor(f.amount, f.currency) * parties, f.currency),
      );
    } catch {
      missing.push(String(f.label || 'Required charge'));
    }
  }
  return { totals, missing };
}
