import type { PathwayRecord, VisaRecord } from '@shared/domain.ts';

export type CataloguePathway = Pick<
  PathwayRecord,
  'id' | 'country_code' | 'category' | 'source' | 'title' | 'imported'
>;

function normalized(value: string) {
  return value
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function titleWords(title: string, record: VisaRecord) {
  const countryNames = [record.name, record.country];
  if (record.country === 'GB') countryNames.push('UK', 'United Kingdom', 'Britain');
  if (record.country === 'US') countryNames.push('US', 'USA', 'United States');
  let name = ' ' + normalized(title) + ' ';
  for (const country of countryNames) {
    name = name.replaceAll(' ' + normalized(country) + ' ', ' ');
  }
  const boilerplate = new Set([
    'a',
    'an',
    'the',
    'apply',
    'application',
    'applications',
    'for',
    'of',
    'in',
    'to',
    'and',
    'visa',
    'visas',
    'permit',
    'permits',
    'programme',
    'program',
    'guidance',
    'route',
  ]);
  const equivalents: Record<string, string> = {
    authorisation: 'authorization',
    residency: 'residence',
    study: 'student',
    students: 'student',
    tourist: 'visitor',
    tourism: 'visitor',
    workers: 'worker',
  };
  return [
    ...new Set(
      name
        .split(' ')
        .filter((word) => word && !boilerplate.has(word))
        .map((word) => equivalents[word] ?? word),
    ),
  ].sort();
}

function sourceUrl(source: string) {
  try {
    const url = new URL(source);
    url.hash = '';
    url.hostname = url.hostname.replace(/^www\./, '');
    url.pathname = url.pathname.replace(/\/+$/, '') || '/';
    for (const key of [...url.searchParams.keys()]) {
      if (/^(utm_|fbclid$|gclid$)/i.test(key)) url.searchParams.delete(key);
    }
    url.searchParams.sort();
    return url.href;
  } catch {
    return '';
  }
}

function similarTitle(left: string[], right: string[]) {
  const shared = left.filter((word) => right.includes(word)).length;
  return shared > 0 && shared / Math.max(left.length, right.length) >= 0.6;
}

function acronymMatches(left: string, right: string) {
  const abbreviations = left.match(/\b[A-Z][A-Z0-9]{1,7}\b/g) ?? [];
  const words = normalized(right)
    .split(' ')
    .filter((word) => !['apply', 'for', 'a', 'an', 'the', 'and', 'of'].includes(word));
  const initials = words.map((word) => word[0]).join('');
  return (
    initials.length >= 2 &&
    abbreviations.some((word) => word.toLowerCase() === initials)
  );
}

/** Strong matches share a pathway. Possible matches remain hidden for staff review. */
export async function catalogueIdentity(
  record: VisaRecord,
  aliases: Map<string, string>,
  known: CataloguePathway[],
  previous?: string,
) {
  const mapped = aliases.get(record.external);
  if (mapped) return { id: mapped, ambiguous: false };

  const words = titleWords(record.title, record);
  const source = sourceUrl(record.source);
  const sameCountry = known.filter(
    (pathway) => pathway.country_code === record.country,
  );
  const exact = new Set(
    sameCountry
      .filter((pathway) => {
        if (pathway.category !== record.category) return false;
        const sameTitle = normalized(pathway.title) === normalized(record.title);
        const sameSource = source && sourceUrl(pathway.source) === source;
        const sameWords =
          words.length >= 2 &&
          titleWords(pathway.title, record).join('|') === words.join('|');
        return sameWords || (sameTitle && (!pathway.imported || sameSource));
      })
      .map((pathway) => pathway.id),
  );
  if (exact.size === 1) return { id: [...exact][0], ambiguous: false };

  // Keep a resolved provider record attached when its supplier changes its name or URL.
  if (previous && exact.size === 0) return { id: previous, ambiguous: false };

  const identity =
    words.length >= 2
      ? words.join('-')
      : normalized(record.identity).replaceAll(' ', '-') || record.identity;
  const bytes = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode([record.country, record.category, identity].join('|')),
  );
  const id =
    'visa-' +
    record.country.toLowerCase() +
    '-' +
    Array.from(new Uint8Array(bytes).slice(0, 12), (value) =>
      value.toString(16).padStart(2, '0'),
    ).join('');
  const ambiguous =
    exact.size > 1 ||
    sameCountry.some((pathway) => {
      if (pathway.id === id) return false;
      const sameSource = Boolean(source && sourceUrl(pathway.source) === source);
      const sameTitle = normalized(pathway.title) === normalized(record.title);
      const similar = similarTitle(words, titleWords(pathway.title, record));
      const acronym =
        acronymMatches(record.title, pathway.title) ||
        acronymMatches(pathway.title, record.title);
      return (
        sameTitle ||
        sameSource ||
        acronym ||
        (pathway.category === record.category && similar)
      );
    });
  return { id, ambiguous };
}
