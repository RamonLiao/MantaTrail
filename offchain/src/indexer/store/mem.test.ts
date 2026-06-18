import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemStore } from './mem.ts';
import type { IndexedRow } from '../types.ts';

function sampleBatch(): IndexedRow[] {
  return [
    { kind: 'workspace', workspaceId: '0xw', owner: '0xo', name: 'demo', createdAtMs: '1', txDigest: 'T1', eventSeq: '0' },
    { kind: 'member_change', workspaceId: '0xw', member: '0xm', added: true, txDigest: 'T1', eventSeq: '1' },
    { kind: 'artifact', artifactId: '0xa1', workspaceId: '0xw', artifactKind: 0, walrusBlobIdHex: 'aa', contentHashHex: 'bb', creator: '0xo', createdAtMs: '2', encrypted: false, txDigest: 'T1', eventSeq: '2' },
    { kind: 'artifact', artifactId: '0xa2', workspaceId: '0xw', artifactKind: 2, walrusBlobIdHex: 'cc', contentHashHex: 'dd', creator: '0xo', createdAtMs: '3', encrypted: false, txDigest: 'T1', eventSeq: '3' },
    { kind: 'lineage_edge', edgeId: '0xe1', workspaceId: '0xw', fromArtifact: '0xa1', toArtifact: '0xa2', transformKind: 1, createdAtMs: '4', txDigest: 'T1', eventSeq: '4' },
  ];
}

test('commitBatch persists rows + cursor; graph assembles', async () => {
  const s = new MemStore();
  await s.commitBatch(sampleBatch(), { txDigest: 'T1', eventSeq: '4' });
  assert.deepEqual(await s.getCursor(), { txDigest: 'T1', eventSeq: '4' });
  const g = await s.getGraph('0xw');
  assert.equal(g.nodes.length, 2);
  assert.equal(g.edges.length, 1);
  const ws = await s.getWorkspace('0xw');
  assert.deepEqual(ws?.members, ['0xm']);
});

test('idempotent: replaying the same batch does not duplicate rows', async () => {
  const s = new MemStore();
  await s.commitBatch(sampleBatch(), { txDigest: 'T1', eventSeq: '4' });
  await s.commitBatch(sampleBatch(), { txDigest: 'T1', eventSeq: '4' });
  const g = await s.getGraph('0xw');
  assert.equal(g.nodes.length, 2);
  assert.equal(g.edges.length, 1);
});

test('current membership = latest added per (workspace, member)', async () => {
  const s = new MemStore();
  await s.commitBatch(
    [
      { kind: 'workspace', workspaceId: '0xw', owner: '0xo', name: 'd', createdAtMs: '1', txDigest: 'T1', eventSeq: '0' },
      { kind: 'member_change', workspaceId: '0xw', member: '0xm', added: true, txDigest: 'T1', eventSeq: '1' },
      { kind: 'member_change', workspaceId: '0xw', member: '0xm', added: false, txDigest: 'T2', eventSeq: '0' },
    ],
    { txDigest: 'T2', eventSeq: '0' },
  );
  const ws = await s.getWorkspace('0xw');
  assert.deepEqual(ws?.members, []); // removed
});

test('atomic: a throwing row aborts the whole batch, cursor unchanged', async () => {
  const s = new MemStore();
  await s.commitBatch(sampleBatch(), { txDigest: 'T1', eventSeq: '4' });
  // @ts-expect-error inject a malformed row to force a throw mid-batch
  await assert.rejects(s.commitBatch([{ kind: 'nope' }], { txDigest: 'T9', eventSeq: '9' }));
  assert.deepEqual(await s.getCursor(), { txDigest: 'T1', eventSeq: '4' });
});
