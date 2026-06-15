/**
 * Unit + monkey tests for buildCommitBacktest's client-side guards and PTB shape.
 * Pure: no chain, no deploy. Run: node --import tsx --test src/commit_backtest.test.ts
 *
 * These guards mirror artifact::mint asserts — the test encodes WHY (a bad call must
 * never reach the chain, and the frozen DAG must never get malformed bytes), not just
 * that a throw happens.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Transaction } from '@mysten/sui/transactions';
import { buildCommitBacktest, type CommitBacktestParams } from './commit_backtest.ts';

const PKG = '0x2';
const ID = (n: number) => '0x' + n.toString(16).padStart(64, '0');

function valid(over: Partial<CommitBacktestParams> = {}): CommitBacktestParams {
  return {
    packageId: PKG,
    memberCapId: ID(1),
    datasetId: ID(2),
    strategyId: ID(3),
    walrusBlobId: new Uint8Array(32).fill(1),
    contentHash: new Uint8Array(32).fill(2),
    metadata: '{"name":"ok"}',
    encrypted: false,
    sealId: new Uint8Array(0),
    ...over,
  };
}

test('happy path builds a PTB with 6 commands (mint + 2 edges + 3 freeze)', () => {
  const tx = buildCommitBacktest(valid());
  const data = tx.getData();
  assert.equal(data.commands.length, 6);
  // first is mint, last three are freezes
  assert.ok(data.commands.every((c) => c.$kind === 'MoveCall'));
});

test('encrypted result carries a non-empty sealId without throwing', () => {
  assert.doesNotThrow(() =>
    buildCommitBacktest(valid({ encrypted: true, sealId: new Uint8Array(48).fill(7) })),
  );
});

// --- monkey: boundary lengths ---
for (const len of [0, 31, 33, 64]) {
  test(`rejects walrusBlobId of ${len} bytes (must be 32)`, () => {
    assert.throws(
      () => buildCommitBacktest(valid({ walrusBlobId: new Uint8Array(len) })),
      /walrusBlobId must be exactly 32 bytes/,
    );
  });
  test(`rejects contentHash of ${len} bytes (must be 32)`, () => {
    assert.throws(
      () => buildCommitBacktest(valid({ contentHash: new Uint8Array(len) })),
      /contentHash must be exactly 32 bytes/,
    );
  });
}

test('accepts metadata exactly 512 bytes, rejects 513', () => {
  assert.doesNotThrow(() => buildCommitBacktest(valid({ metadata: 'a'.repeat(512) })));
  assert.throws(
    () => buildCommitBacktest(valid({ metadata: 'a'.repeat(513) })),
    /metadata exceeds 512 bytes/,
  );
});

test('metadata length is measured in UTF-8 bytes, not chars (multibyte)', () => {
  // '€' = 3 bytes; 171 * 3 = 513 bytes > 512 even though 171 chars
  assert.throws(
    () => buildCommitBacktest(valid({ metadata: '€'.repeat(171) })),
    /metadata exceeds 512 bytes/,
  );
});

test('rejects non-empty sealId when encrypted is false', () => {
  assert.throws(
    () => buildCommitBacktest(valid({ encrypted: false, sealId: new Uint8Array(1) })),
    /sealId must be empty when encrypted is false/,
  );
});

test('rejects identical dataset and strategy ids', () => {
  assert.throws(
    () => buildCommitBacktest(valid({ datasetId: ID(9), strategyId: ID(9) })),
    /must be distinct artifacts/,
  );
});

test('composes onto a caller-provided tx instead of creating a new one', () => {
  const tx = new Transaction();
  tx.moveCall({ target: `${PKG}::foo::bar` }); // pre-existing command
  const returned = buildCommitBacktest(valid(), tx);
  assert.equal(returned, tx); // same instance, not a fresh one
  assert.equal(tx.getData().commands.length, 1 + 6); // pre-existing + commit_backtest
});
