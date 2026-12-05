import { HttpError } from './http-error.ts';

export const documentTags = {
  passport: 'Passport',
  acceptance: 'Letter of acceptance',
  enrolment: 'Confirmation of enrolment',
  funds: 'Proof of funds',
  health: 'Health insurance',
  language: 'Language certificate',
  qualification: 'Qualification',
  sponsor: 'Sponsorship certificate',
  itinerary: 'Travel itinerary',
};

export function validateTag(value: unknown) {
  if (value == null || value === '') return null;
  if (typeof value !== 'string' || !Object.hasOwn(documentTags, value))
    throw new HttpError(400, 'Choose a listed document type.');
  return value;
}

export function checklistTag(
  item: Pick<import('./types.ts').ChecklistItem, 'id' | 'document' | 'documentTag'>,
) {
  if (!item.document) return null;
  if (Object.hasOwn(item, 'documentTag')) return validateTag(item.documentTag);
  return Object.hasOwn(documentTags, item.id) ? item.id : null;
}
