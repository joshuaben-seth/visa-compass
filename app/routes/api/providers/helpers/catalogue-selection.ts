import type { VisaRecord } from '@shared/domain.ts';
import { hasPreparationChecklist } from '@shared/preparation.ts';

export interface CatalogueSource extends VisaRecord {
  provider: string;
  version: string;
  checked: string | null;
  expires: string;
  active: boolean;
}

export function sourceHasChecklist(source: CatalogueSource) {
  return hasPreparationChecklist({
    requirements: source.requirements,
    // Older payloads predate the explicit capability flag. Only ImmigrationOK
    // fetched route-specific checklists; the other adapters supplied guidance.
    checklistAvailable:
      source.checklistAvailable ?? source.provider === 'immigrationok',
  });
}

function informationScore(source: CatalogueSource) {
  return (
    [source.summary, source.eligibility, source.timing, source.fees].filter((value) =>
      value.trim(),
    ).length +
    Object.keys(source.facts).length +
    source.rules.length +
    source.feeLines.length
  );
}

/** Compare applicable records without combining conflicting rules or checklist variants. */
export function selectCatalogueSource(
  sources: CatalogueSource[],
  applicant: { passport?: unknown; residence?: unknown },
) {
  return sources
    .filter(
      (source) =>
        source.active &&
        (!applicant.passport ||
          !source.passports.length ||
          source.passports.includes(String(applicant.passport))) &&
        (!applicant.residence ||
          !source.residences.length ||
          source.residences.includes(String(applicant.residence))),
    )
    .sort(
      (left, right) =>
        Number(sourceHasChecklist(right)) - Number(sourceHasChecklist(left)) ||
        (!applicant.passport
          ? Number(left.passports.length > 0) - Number(right.passports.length > 0)
          : 0) ||
        informationScore(right) - informationScore(left) ||
        left.provider.localeCompare(right.provider) ||
        left.external.localeCompare(right.external),
    )[0];
}
