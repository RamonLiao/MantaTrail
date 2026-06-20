// Mirror of offchain/src/indexer/types.ts read-model rows. u64 = string.
export interface ArtifactRow {
  artifactId: string; workspaceId: string; kind: number;
  walrusBlobIdHex: string; contentHashHex: string;
  creator: string; createdAtMs: string; encrypted: boolean;
}
export interface EdgeRow {
  edgeId: string; workspaceId: string; fromArtifact: string; toArtifact: string;
  transformKind: number; createdAtMs: string;
}
export interface WorkspaceRow { workspaceId: string; owner: string; name: string; createdAtMs: string; }
export interface Graph { nodes: ArtifactRow[]; edges: EdgeRow[]; }
