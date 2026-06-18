import { bytesToHex } from '../hash/canonical.ts';
import type { IndexedRow, RawEvent } from './types.ts';

/**
 * Decode a Move vector<u8> field. gRPC returned these as STANDARD base64 strings
 * (see tasks/lessons.md 2026-06-15). ⚠ GraphQL encoding is confirmed on the manual
 * e2e gate (Task 8); if it differs, this is the single place to adjust.
 */
function decodeBytes32(v: unknown, field: string): string {
  if (typeof v !== 'string') throw new Error(`${field}: expected base64 string, got ${typeof v}`);
  const buf = Buffer.from(v, 'base64');
  if (buf.length !== 32) throw new Error(`${field}: expected 32 bytes, got ${buf.length}`);
  return bytesToHex(new Uint8Array(buf));
}

function str(j: Record<string, unknown>, k: string): string {
  const v = j[k];
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'bigint') return String(v);
  throw new Error(`field ${k}: expected string-ish, got ${typeof v}`);
}
function num(j: Record<string, unknown>, k: string): number {
  const v = j[k];
  if (typeof v === 'number') return v;
  if (typeof v === 'string' && /^\d+$/.test(v)) return Number(v);
  throw new Error(`field ${k}: expected number, got ${typeof v}`);
}
function bool(j: Record<string, unknown>, k: string): boolean {
  const v = j[k];
  if (typeof v === 'boolean') return v;
  throw new Error(`field ${k}: expected boolean, got ${typeof v}`);
}

/** Match on the trailing ::module::Name so it is package-id agnostic. */
function suffix(type: string): string {
  const parts = type.split('::');
  if (parts.length < 3) throw new Error(`malformed event type: ${type}`);
  return `${parts[parts.length - 2]}::${parts[parts.length - 1]}`;
}

export function parseEvent(raw: RawEvent): IndexedRow {
  const j = raw.parsedJson;
  const cur = { txDigest: raw.txDigest, eventSeq: raw.eventSeq };
  switch (suffix(raw.type)) {
    case 'workspace::WorkspaceCreated':
      return { kind: 'workspace', workspaceId: str(j, 'workspace_id'), owner: str(j, 'owner'), name: str(j, 'name'), createdAtMs: str(j, 'created_at_ms'), ...cur };
    case 'workspace::MemberChanged':
      return { kind: 'member_change', workspaceId: str(j, 'workspace_id'), member: str(j, 'member'), added: bool(j, 'added'), ...cur };
    case 'artifact::ArtifactCreated':
      return {
        kind: 'artifact',
        artifactId: str(j, 'artifact_id'),
        workspaceId: str(j, 'workspace_id'),
        artifactKind: num(j, 'kind'),
        walrusBlobIdHex: decodeBytes32(j['walrus_blob_id'], 'walrus_blob_id'),
        contentHashHex: decodeBytes32(j['content_hash'], 'content_hash'),
        creator: str(j, 'creator'),
        createdAtMs: str(j, 'created_at_ms'),
        encrypted: bool(j, 'encrypted'),
        ...cur,
      };
    case 'lineage::LineageEdgeCreated':
      return {
        kind: 'lineage_edge',
        edgeId: str(j, 'edge_id'),
        workspaceId: str(j, 'workspace_id'),
        fromArtifact: str(j, 'from_artifact'),
        toArtifact: str(j, 'to_artifact'),
        transformKind: num(j, 'transform_kind'),
        createdAtMs: str(j, 'created_at_ms'),
        ...cur,
      };
    case 'signal_market::ListingCreated':
      return { kind: 'listing', listingId: str(j, 'listing_id'), workspaceId: str(j, 'workspace_id'), artifactId: str(j, 'artifact_id'), seller: str(j, 'seller'), price: str(j, 'price'), periodMs: str(j, 'period_ms'), ...cur };
    case 'signal_market::Subscribed':
      return { kind: 'subscription', listingId: str(j, 'listing_id'), subscriber: str(j, 'subscriber'), expiryMs: str(j, 'expiry_ms'), paid: str(j, 'paid'), ...cur };
    default:
      throw new Error(`unknown event type: ${raw.type}`);
  }
}
