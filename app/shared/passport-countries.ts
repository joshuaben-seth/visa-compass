import countries from './countries.json';

const codes = new Set(countries.map((country) => country.code));

export function passportCountries(value: unknown): string[] | undefined {
  if (
    !Array.isArray(value) ||
    value.length > codes.size ||
    value.some((code) => !codes.has(code))
  )
    return;
  return [...new Set<string>(value)].sort();
}
