import { test } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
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
  await s.commitBatch(rows, 'TOK_3');
  await s.commitBatch(rows, 'TOK_3'); // replay -> no dupes

  const g = await s.getGraph('0xw');
  assert.equal(g.nodes.length, 2);
  assert.equal(g.edges.length, 1);
  assert.equal(await s.getCursor(), 'TOK_3');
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
    'TOK_TX_10',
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
    'TOK_BASE',
  );
  const badBatch: IndexedRow[] = [
    { kind: 'workspace', workspaceId: '0xw2', owner: '0xo', name: 'd2', createdAtMs: '5', txDigest: 'T2', eventSeq: '0' },
    // @ts-expect-error inject a malformed row to force applyRow to throw mid-transaction
    { kind: 'nope' },
  ];
  await assert.rejects(s.commitBatch(badBatch, 'TOK_BAD'));
  assert.equal(await s.getCursor(), 'TOK_BASE'); // unchanged
  assert.equal((await s.listWorkspaces()).length, 1); // 0xw2 rolled back, only 0xw survives
  await s.close();
});

test('PgStore: getArtifactsByDigest returns artifacts for digest, empty for unknown', { skip: !URL ? 'DATABASE_URL not set' : false }, async () => {
  const s = new PgStore(URL!);
  await s.init();
  await s.truncateAll();
  await s.commitBatch(
    [
      { kind: 'artifact', artifactId: '0xb1', workspaceId: '0xw', artifactKind: 0, walrusBlobIdHex: 'aa', contentHashHex: 'bb', creator: '0xo', createdAtMs: '1', encrypted: false, txDigest: 'DIGX', eventSeq: '0' },
      { kind: 'artifact', artifactId: '0xb2', workspaceId: '0xw', artifactKind: 2, walrusBlobIdHex: 'cc', contentHashHex: 'dd', creator: '0xo', createdAtMs: '2', encrypted: false, txDigest: 'DIGY', eventSeq: '0' },
    ],
    'TOK_DIG',
  );
  const got = await s.getArtifactsByDigest('DIGX');
  assert.equal(got.length, 1);
  assert.equal(got[0]!.artifactId, '0xb1');
  assert.deepEqual(await s.getArtifactsByDigest('NOPE'), []);
  await s.close();
});

// Migration regression: a DB created under the OLD cursor(tx_digest,event_seq) schema
// must survive init() without crashing getCursor() ("page_token does not exist").
// The obsolete {tx,seq} value is meaningless as an opaque token -> resync from genesis.
test('PgStore: init() migrates an old cursor(tx_digest,event_seq) table', { skip: !URL ? 'DATABASE_URL not set' : false }, async () => {
  const pool = new pg.Pool({ connectionString: URL });
  await pool.query('DROP TABLE IF EXISTS cursor');
  await pool.query('CREATE TABLE cursor (id INTEGER PRIMARY KEY CHECK (id = 0), tx_digest TEXT NOT NULL, event_seq TEXT NOT NULL)');
  await pool.query("INSERT INTO cursor (id, tx_digest, event_seq) VALUES (0, 'OLD', '7')");
  await pool.end();

  const s = new PgStore(URL!);
  await s.init(); // runs schema.sql incl. the ALTER migration
  assert.equal(await s.getCursor(), null); // old row's page_token is NULL -> genesis resync
  await s.commitBatch([], 'NEW_TOKEN'); // new write path works post-migration
  assert.equal(await s.getCursor(), 'NEW_TOKEN');
  await s.close();
});
