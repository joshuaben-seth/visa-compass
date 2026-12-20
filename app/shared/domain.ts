import type {
  documentReviews,
  documents,
  pathways,
  serviceOrders,
  visaOffers,
  visaProviders,
} from '@db/schema.ts';
import type { InferSelectModel } from 'drizzle-orm';
import type { ChecklistItem } from './types.ts';

export type PathwayRecord = Omit<
  InferSelectModel<typeof pathways, { dbColumnNames: true }>,
  'publication_review' | 'directory_overview'
>;
export type DocumentRecord = InferSelectModel<
  typeof documents,
  { dbColumnNames: true }
>;
export type ServiceOrder = InferSelectModel<
  typeof serviceOrders,
  { dbColumnNames: true }
>;
export type VisaOffer = InferSelectModel<typeof visaOffers, { dbColumnNames: true }>;
export type VisaProvider = InferSelectModel<
  typeof visaProviders,
  { dbColumnNames: true }
>;
export type DocumentReview = InferSelectModel<
  typeof documentReviews,
  { dbColumnNames: true }
>;
export type Facts = Record<string, string | number>;
export type ProfileAnswers = Record<string, string | number | undefined>;
export interface ConditionRule {
  field?: string;
  unit?: string;
  op?: string;
  value?: string | number | Array<string | number>;
  label?: string;
  source?: string;
  providerSource?: string;
  effective_from?: string;
  expires_at?: string;
  exceptions?: ConditionRule[];
}
export interface FeeLine {
  kind?: string;
  optional?: boolean;
  basis?: string;
  amount?: string | number;
  currency: string;
  label?: string;
  conditions?: ConditionRule[];
}
export interface VisaRecord {
  external: string;
  identity: string;
  country: string;
  name: string;
  title: string;
  category: string;
  summary: string;
  eligibility: string;
  requirements: (ChecklistItem & { source?: string; conditions?: ConditionRule[] })[];
  checklistAvailable?: boolean;
  source: string;
  facts: Facts;
  passports: string[];
  timing: string;
  fees: string;
  rules: ConditionRule[];
  feeLines: FeeLine[];
  residences: string[];
  effective: string | null;
  validUntil?: string | null;
  retail?: unknown;
  variant?: string;
}
export interface Pathway extends Omit<
  PathwayRecord,
  | 'requirements'
  | 'facts'
  | 'passport_countries'
  | 'published'
  | 'research_evidence'
  | 'import_version'
  | 'ai_enabled'
  | 'ai_checked_at'
  | 'ai_validated_at'
  | 'ai_validated_revision'
  | 'ai_status'
> {
  requirements: (ChecklistItem & { conditions?: ConditionRule[] })[];
  facts: Facts;
  passport_countries: string[];
  published: boolean;
  application_passport?: string;
  rules?: ConditionRule[];
  feeLines?: FeeLine[];
  residences?: string[];
  sourceVersion?: string;
  informationOnly?: boolean;
  checklistAvailable?: boolean;
  eligibilityConditions?: { label: string; state: string }[];
  research?: unknown;
}
export interface Plan {
  id: string;
  note: string;
  pathwayId: string;
  pathway: Pathway;
  createdAt: string;
}
export interface DocumentSummary {
  id: string;
  name: string;
  mime: string;
  size: number;
  tag: string | null;
  created_at: string;
  item_id?: string;
  items?: { id: string; label: string }[];
  passport_country?: string | null;
  automatic?: boolean;
}
export interface ServiceQuote {
  recheck?: string;
  repeat?: boolean;
  service: string;
  route: string;
  currency: string;
  total: string;
  government: string;
  supplier: string | null;
  markup: string | null;
}
export interface ServiceSelection {
  parent?: string;
  files: Pick<DocumentSummary, 'id' | 'name' | 'mime' | 'items'>[];
  providerConsent?: boolean;
  category?: string;
  destination: string;
  consentedAt: string;
  purpose?: string;
  from?: string;
  name?: string;
  nationality?: string;
  email?: string;
  depart?: string;
  returnDate?: string;
  pages?: import('./provider-types.ts').ReviewPage[];
  passport?: string;
  residence?: string;
  party?: {
    given_name: string;
    family_name: string;
    date_of_birth: string;
    [key: string]: string;
  }[];
  [key: string]: unknown;
}
