export interface Member {
  id: string;
  name: string;
  email: string;
  free_application: string | null;
  role: 'member' | 'admin';
  canManageTeam: number;
  staffPages?: string[];
  emailVerified: number;
  review_version?: string;
}

export interface ChecklistItem {
  id: string;
  label: string;
  detail: string;
  document: boolean;
  documentTag?: string | null;
  source?: string;
  passport_countries?: string[];
}

export interface PathwayCard {
  overview?: string;
  id: string;
  title: string;
  country: string;
  country_code: string;
  category: string;
  summary: string;
  passport_countries?: string[];
  image_id: string | null;
}

export interface DirectoryAdminRow extends Pick<
  PathwayCard,
  'id' | 'title' | 'country_code' | 'country' | 'category'
> {
  archived: number;
  published: number | boolean;
  pendingReason?: string;
  publicationSource?: string;
  publicationEvidence?: string[];
  publicationCheckedAt?: number;
  canRetryPublication?: boolean;
  directoryVisible?: boolean;
  facts?: Record<string, string | number>;
}

export interface EditorPathway extends PathwayCard {
  revision: number;
  fees: string;
  timing: string;
  eligibility: string;
  facts: Record<string, string | number>;
  requirements: ChecklistItem[];
  reviewed_on: string;
  source: string;
  research?: unknown;
  published: boolean;
}

export interface Session {
  user: Member | null;
  google: boolean;
  email?: boolean;
  legacy?: boolean;
  mixpanelToken?: string;
  translationEnabled?: boolean;
  documentTags?: Record<string, string>;
  policies?: { versions: Record<string, string>; pending: string[] };
}
