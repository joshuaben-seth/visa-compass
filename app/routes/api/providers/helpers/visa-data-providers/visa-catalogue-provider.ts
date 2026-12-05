import type { VisaRecord } from '@shared/domain.ts';

/** Provider-owned, JSON-serializable pagination state, persisted between batches. */
export type FeedCursor = Record<string, unknown>;

export interface FeedPage {
  records: VisaRecord[];
  next: FeedCursor | null;
}

/** Adapters normalize supplier data before it reaches the catalogue importer. */
export interface VisaCatalogueProvider {
  page(cursor: FeedCursor): Promise<FeedPage>;
}
