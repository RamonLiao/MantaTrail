import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseEvent } from './parse.ts';
import type { RawEvent } from './types.ts';

const base = { txDigest: 'D1', eventSeq: '0' };
// 32 bytes (0x00..0x1f) as standard base64 — mirrors the gRPC vector<u8> encoding lesson.
const B64_32 = Buffer.from(Array.from({ length: 32 }, (_, i) => i)).toString('base64');
const HEX_32 = '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f';

test('parses ArtifactCreated, decoding vector<u8> base64 -> hex', () => {
  const raw: RawEvent = {
    ...base,
    type: '0xPKG::artifact::ArtifactCreated',
    parsedJson: {
      workspace_id: '0xws',
      artifact_id: '0xart',
      kind: 0,
      walrus_blob_id: B64_32,
      content_hash: B64_32,
      creator: '0xcre',
      created_at_ms: '1700000000000',
      encrypted: false,
    },
  };
  const row = parseEvent(raw);
  assert.equal(row.kind, 'artifact');
  if (row.kind !== 'artifact') return;
  assert.equal(row.artifactId, '0xart');
  assert.equal(row.walrusBlobIdHex, HEX_32);
  assert.equal(row.contentHashHex, HEX_32);
  assert.equal(row.artifactKind, 0);
  assert.equal(row.createdAtMs, '1700000000000');
  assert.equal(row.encrypted, false);
});

test('parses the other 5 events by ::module::Name suffix', () => {
  const ws = parseEvent({ ...base, type: 'X::workspace::WorkspaceCreated', parsedJson: { workspace_id: '0xw', owner: '0xo', name: 'demo', created_at_ms: '1' } });
  assert.equal(ws.kind, 'workspace');

  const mc = parseEvent({ ...base, type: 'X::workspace::MemberChanged', parsedJson: { workspace_id: '0xw', member: '0xm', added: true } });
  assert.equal(mc.kind, 'member_change');

  const edge = parseEvent({ ...base, type: 'X::lineage::LineageEdgeCreated', parsedJson: { workspace_id: '0xw', edge_id: '0xe', from_artifact: '0xa', to_artifact: '0xb', transform_kind: 2, created_at_ms: '5' } });
  assert.equal(edge.kind, 'lineage_edge');

  const lst = parseEvent({ ...base, type: 'X::signal_market::ListingCreated', parsedJson: { listing_id: '0xl', workspace_id: '0xw', artifact_id: '0xa', seller: '0xs', price: '1000', period_ms: '86400000' } });
  assert.equal(lst.kind, 'listing');
  if (lst.kind === 'listing') assert.equal(lst.price, '1000');

  const sub = parseEvent({ ...base, type: 'X::signal_market::Subscribed', parsedJson: { listing_id: '0xl', subscriber: '0xu', expiry_ms: '9', paid: '950' } });
  assert.equal(sub.kind, 'subscription');
});

test('rejects unknown event type (fail-loud)', () => {
  assert.throws(() => parseEvent({ ...base, type: 'X::other::Whatever', parsedJson: {} }), /unknown event type/);
});

test('rejects vector<u8> that is not 32 bytes', () => {
  const short = Buffer.from([1, 2, 3]).toString('base64');
  assert.throws(
    () =>
      parseEvent({
        ...base,
        type: 'X::artifact::ArtifactCreated',
        parsedJson: { workspace_id: '0xw', artifact_id: '0xa', kind: 0, walrus_blob_id: short, content_hash: B64_32, creator: '0xc', created_at_ms: '1', encrypted: false },
      }),
    /expected 32 bytes/,
  );
});
