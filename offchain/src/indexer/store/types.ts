import type { ArtifactRow, Cursor, EdgeRow, IndexedRow, ListingRow, SubscriptionRow, WorkspaceRow } from '../types.ts';

export interface Store {
  init(): Promise<void>;
  getCursor(): Promise<Cursor | null>;
  /** Atomic: persist all rows AND advance the cursor, or nothing. Idempotent on dedup key. */
  commitBatch(rows: IndexedRow[], cursor: Cursor): Promise<void>;
  listWorkspaces(): Promise<WorkspaceRow[]>;
  getWorkspace(id: string): Promise<(WorkspaceRow & { members: string[] }) | null>;
  getGraph(workspaceId: string): Promise<{ nodes: ArtifactRow[]; edges: EdgeRow[] }>;
  getArtifact(id: string): Promise<ArtifactRow | null>;
  listListings(): Promise<ListingRow[]>;
  getSubscriptions(listingId: string): Promise<SubscriptionRow[]>;
  close(): Promise<void>;
}
