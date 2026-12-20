export interface PublicationReview {
  state: 'queued' | 'checking' | 'retry' | 'blocked' | 'verified' | 'enriched';
  reason: string;
  checkedAt: number;
  nextAt: number;
  source: string;
  evidence?: string[];
  model?: string;
  failures?: number;
}

export const pathwayBulkLimit = 500;
