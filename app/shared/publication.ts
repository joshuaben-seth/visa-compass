export interface PublicationReview {
  state: 'checking' | 'retry' | 'blocked' | 'verified' | 'enriched';
  reason: string;
  checkedAt: number;
  nextAt: number;
  source: string;
  evidence?: string[];
  model?: string;
  failures?: number;
}
