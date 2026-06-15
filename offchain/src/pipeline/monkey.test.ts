import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runBacktestPipeline, type ArtifactReader } from './backtest.ts';
import { bytesToHex } from '../hash/canonical.ts';

const ID = (n: number) => '0x' + n.toString(16).padStart(64, '0');
const reader: ArtifactReader = {
  async read(id) {
    return { walrusBlobId: id, contentHash: bytesToHex(new Uint8Array(32).fill(1)) };
  },
};

test('backtester 503 (service down) propagates loudly, no PTB', async () => {
  await assert.rejects(
    () => runBacktestPipeline(
      { packageId: '0x2', memberCapId: ID(1), datasetId: ID(2), strategyId: ID(3), params: {}, seed: 1 },
      {
        reader,
        backtester: { async run() { throw new Error('fetch failed'); } } as any,
        walrusBlobIdToBytes: () => new Uint8Array(32),
      },
    ),
    /fetch failed/,
  );
});

test('backtester returning a short content hash is rejected by buildCommitBacktest guard', async () => {
  await assert.rejects(
    () => runBacktestPipeline(
      { packageId: '0x2', memberCapId: ID(1), datasetId: ID(2), strategyId: ID(3), params: {}, seed: 1 },
      {
        reader,
        backtester: { async run() {
          return { resultBlobId: 'R', resultContentHash: 'ab', metadata: '{}', stats: { sharpe: 0, totalReturn: 0, maxDd: 0, nTrades: 0 } };
        } } as any,
        walrusBlobIdToBytes: () => new Uint8Array(32),
      },
    ),
    /must be exactly 32 bytes|even length/i,
  );
});
