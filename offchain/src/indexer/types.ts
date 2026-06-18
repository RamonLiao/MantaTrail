// Per-event idempotency dedup key = {txDigest, eventSeq}, carried as plain fields on
// RawEvent/IndexedRow. NOT the resume cursor — that is the opaque GraphQL page token
// (string) persisted separately by the Store. Two different namespaces.

/** Normalized event from any EventSource. parsedJson keys are Move field names (snake_case). */
export interface RawEvent {
  /** Full Move type, e.g. "0x..::artifact::ArtifactCreated". */
  type: string;
  parsedJson: Record<string, unknown>;
  txDigest: string;
  eventSeq: string;
}

/** Discriminated row, one variant per table. u64 fields are strings; u8 are numbers. */
export type IndexedRow =
  | { kind: 'workspace'; workspaceId: string; owner: string; name: string; createdAtMs: string; txDigest: string; eventSeq: string }
  | { kind: 'member_change'; workspaceId: string; member: string; added: boolean; txDigest: string; eventSeq: string }
  | {
      kind: 'artifact';
      artifactId: string;
      workspaceId: string;
      artifactKind: number;
      walrusBlobIdHex: string;
      contentHashHex: string;
      creator: string;
      createdAtMs: string;
      encrypted: boolean;
      txDigest: string;
      eventSeq: string;
    }
  | {
      kind: 'lineage_edge';
      edgeId: string;
      workspaceId: string;
      fromArtifact: string;
      toArtifact: string;
      transformKind: number;
      createdAtMs: string;
      txDigest: string;
      eventSeq: string;
    }
  | { kind: 'listing'; listingId: string; workspaceId: string; artifactId: string; seller: string; price: string; periodMs: string; txDigest: string; eventSeq: string }
  | { kind: 'subscription'; listingId: string; subscriber: string; expiryMs: string; paid: string; txDigest: string; eventSeq: string };

/** Read-model rows returned by Store reads. */
export interface ArtifactRow {
  artifactId: string;
  workspaceId: string;
  kind: number;
  walrusBlobIdHex: string;
  contentHashHex: string;
  creator: string;
  createdAtMs: string;
  encrypted: boolean;
}
export interface EdgeRow {
  edgeId: string;
  workspaceId: string;
  fromArtifact: string;
  toArtifact: string;
  transformKind: number;
  createdAtMs: string;
}
export interface WorkspaceRow {
  workspaceId: string;
  owner: string;
  name: string;
  createdAtMs: string;
}
export interface ListingRow {
  listingId: string;
  workspaceId: string;
  artifactId: string;
  seller: string;
  price: string;
  periodMs: string;
}
export interface SubscriptionRow {
  listingId: string;
  subscriber: string;
  expiryMs: string;
  paid: string;
}
