import { factGroups } from './pathway-facts.ts';
import {
  checklistItemSchema,
  type ResearchCandidate,
  type ResearchDetail,
} from './research.ts';

export const researchSections: {
  id: string;
  label: string;
  fields: string[];
  notes?: string;
}[] = [
  {
    id: 'overview',
    label: 'Pathway details',
    fields: ['category', 'summary', 'eligibility', 'passport_countries'],
  },
  { id: 'checklist', label: 'Preparation checklist', fields: ['requirements'] },
  {
    id: 'publication',
    label: 'Source and publication',
    fields: ['source', 'reviewed_on'],
  },
  ...factGroups.map(([label, fields], index) => ({
    id: ['costs', 'stay', 'permissions'][index],
    label,
    fields: fields.map(([key]) => key),
    notes: ['fees', 'timing', undefined][index],
  })),
];

export function missingFields(
  route: ResearchCandidate,
  section: (typeof researchSections)[number],
) {
  return section.fields.filter((key) => {
    const value = route.values[key] ?? route.values.facts?.[key];
    if (key === 'passport_countries') return false; // Official guidance may leave passport eligibility unspecified.
    if (key === 'requirements') return !Array.isArray(value) || !value.length;
    if (key === 'source' || key === 'reviewed_on')
      return !value || !route.sections?.publication;
    return (value == null || value === '') && !route.exemptions?.[key];
  });
}

export function unfinishedSections(route: ResearchCandidate) {
  return researchSections.filter(
    (section) => !route.sections?.[section.id] || missingFields(route, section).length,
  );
}

export function mergeSection(
  route: ResearchCandidate,
  section: (typeof researchSections)[number],
  result: ResearchDetail,
) {
  const { facts = {}, ...values } = result.values;
  route.values.facts ||= {};
  route.sections ||= {};
  route.exemptions ||= {};
  for (const [key, value] of Object.entries({ ...values, ...facts })) {
    if (Object.hasOwn(facts, key)) {
      if (typeof value === 'string' || typeof value === 'number' || value === null) {
        if (route.values.facts[key] == null || route.values.facts[key] === '') {
          route.values.facts[key] = value;
          if (result.proofs[key]) route.proofs[key] = result.proofs[key];
        }
      }
      continue;
    }
    const target: Record<string, unknown> = route.values;
    if (
      (key === 'source' &&
        section.id === 'publication' &&
        target.source === route.proofs.source?.original) ||
      target[key] == null ||
      target[key] === '' ||
      (Array.isArray(target[key]) && !target[key].length)
    ) {
      target[key] = value;
      if (result.proofs[key]) route.proofs[key] = result.proofs[key];
      if (key === 'requirements' && Array.isArray(value))
        for (const item of value) {
          const step = checklistItemSchema.safeParse(item);
          if (step.success) route.proofs[step.data.id] = result.proofs[step.data.id];
        }
    }
  }
  for (const key of Object.keys(result.exemptions || {})) {
    if (route.values.facts[key] != null && route.values.facts[key] !== '') continue;
    route.exemptions[key] = true;
    route.proofs[key] = result.proofs[key];
  }
  if (result.proofs.source_published_on)
    route.proofs.source_published_on = result.proofs.source_published_on;
  route.sections[section.id] =
    section.id === 'publication' ? Boolean(values.source && values.reviewed_on) : true;
  route.pending = unfinishedSections(route).length > 0;
}
