import type { Pathway } from './domain.ts';

const guidanceItems = new Set(['official-guidance', 'supporting-files', 'attribution']);

/** A source link or a generic request to upload files is not an application checklist. */
export function hasPreparationChecklist(
  pathway: Pick<Pathway, 'requirements' | 'checklistAvailable'>,
) {
  return (
    pathway.checklistAvailable !== false &&
    pathway.requirements.some(
      (item) => item.label.trim() && !guidanceItems.has(item.id),
    )
  );
}
