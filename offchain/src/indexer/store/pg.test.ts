import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PgStore } from './pg.ts';
import type { IndexedRow } from '../types.ts';

const URL = process.env.DATABASE_URL;

// Integration test: requires a live Postgres. Skipped (loudly) when DATABASE_URL is unset.
test('PgStore: commitBatch is idempotent + atomic + reads assemble graph', { skip: !URL ? 'DATABASE_URL not set' : false }, async () => {
  const s = new PgStore(URL!);
  await s.init();
  // clean slate for repeatable runs
  await s.truncateAll();

  const rows: IndexedRow[] = [
    { kind: 'workspace', workspaceId: '0xw', owner: '0xo', name: 'demo', createdAtMs: '1', txDigest: 'T1', eventSeq: '0' },
    { kind: 'artifact', artifactId: '0xa1', workspaceId: '0xw', artifactKind: 0, walrusBlobIdHex: 'aa', contentHashHex: 'bb', creator: '0xo', createdAtMs: '2', encrypted: false, txDigest: 'T1', eventSeq: '1' },
    { kind: 'artifact', artifactId: '0xa2', workspaceId: '0xw', artifactKind: 2, walrusBlobIdHex: 'cc', contentHashHex: 'dd', creator: '0xo', createdAtMs: '3', encrypted: false, txDigest: 'T1', eventSeq: '2' },
    { kind: 'lineage_edge', edgeId: '0xe1', workspaceId: '0xw', fromArtifact: '0xa1', toArtifact: '0xa2', transformKind: 1, createdAtMs: '4', txDigest: 'T1', eventSeq: '3' },
  ];
  await s.commitBatch(rows, { txDigest: 'T1', eventSeq: '3' });
  await s.commitBatch(rows, { txDigest: 'T1', eventSeq: '3' }); // replay -> no dupes

  const g = await s.getGraph('0xw');
  assert.equal(g.nodes.length, 2);
  assert.equal(g.edges.length, 1);
  assert.deepEqual(await s.getCursor(), { txDigest: 'T1', eventSeq: '3' });
  await s.close();
});

// Regression for the TEXT-ordering bug: add at event_seq '2', remove at '10' in the
// SAME tx. Lexicographically '10' < '2', so a (tx_digest,event_seq) DESC ordering
// would resolve the ADD as "latest" and wrongly report the member present.
// Must resolve by ingest_seq (insertion order) → member is removed.
test('PgStore: latest membership uses insertion order, not TEXT (event_seq 10 > 2)', { skip: !URL ? 'DATABASE_URL not set' : false }, async () => {
  const s = new PgStore(URL!);
  await s.init();
  await s.truncateAll();
  await s.commitBatch(
    [
      { kind: 'workspace', workspaceId: '0xw', owner: '0xo', name: 'd', createdAtMs: '1', txDigest: 'TX', eventSeq: '0' },
      { kind: 'member_change', workspaceId: '0xw', member: '0xm', added: true, txDigest: 'TX', eventSeq: '2' },
      { kind: 'member_change', workspaceId: '0xw', member: '0xm', added: false, txDigest: 'TX', eventSeq: '10' },
    ],
    { txDigest: 'TX', eventSeq: '10' },
  );
  const ws = await s.getWorkspace('0xw');
  assert.deepEqual(ws?.members, []); // removed wins (insertion order), despite '10' < '2' as TEXT
  await s.close();
});

// C2: the BEGIN/ROLLBACK atomicity path. A malformed row thrown mid-batch must roll
// back ALL rows AND leave the cursor unchanged — the load-bearing co-commit guarantee.
test('PgStore: a throwing row rolls back the whole batch + cursor (atomic)', { skip: !URL ? 'DATABASE_URL not set' : false }, async () => {
  const s = new PgStore(URL!);
  await s.init();
  await s.truncateAll();
  await s.commitBatch(
    [{ kind: 'workspace', workspaceId: '0xw', owner: '0xo', name: 'd', createdAtMs: '1', txDigest: 'T1', eventSeq: '0' }],
    { txDigest: 'T1', eventSeq: '0' },
  );
  const badBatch: IndexedRow[] = [
    { kind: 'workspace', workspaceId: '0xw2', owner: '0xo', name: 'd2', createdAtMs: '5', txDigest: 'T2', eventSeq: '0' },
    // @ts-expect-error inject a malformed row to force applyRow to throw mid-transaction
    { kind: 'nope' },
  ];
  await assert.rejects(s.commitBatch(badBatch, { txDigest: 'T2', eventSeq: '9' }));
  assert.deepEqual(await s.getCursor(), { txDigest: 'T1', eventSeq: '0' }); // unchanged
  assert.equal((await s.listWorkspaces()).length, 1); // 0xw2 rolled back, only 0xw survives
  await s.close();
});
