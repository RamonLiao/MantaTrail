import type { ArtifactRow, EdgeRow, IndexedRow, ListingRow, SubscriptionRow, WorkspaceRow } from '../types.ts';

export interface Store {
  init(): Promise<void>;
  /** Opaque GraphQL page token to resume from (the source's `after` arg), or null at genesis. */
  getCursor(): Promise<string | null>;
  /** Atomic: persist all rows AND advance the cursor, or nothing. Idempotent on per-row dedup key. */
  commitBatch(rows: IndexedRow[], cursor: string): Promise<void>;
  listWorkspaces(): Promise<WorkspaceRow[]>;
  getWorkspace(id: string): Promise<(WorkspaceRow & { members: string[] }) | null>;
  getGraph(workspaceId: string): Promise<{ nodes: ArtifactRow[]; edges: EdgeRow[] }>;
  getArtifact(id: string): Promise<ArtifactRow | null>;
  getArtifactsByDigest(digest: string): Promise<ArtifactRow[]>;
  listListings(): Promise<ListingRow[]>;
  getSubscriptions(listingId: string): Promise<SubscriptionRow[]>;
  close(): Promise<void>;
}
