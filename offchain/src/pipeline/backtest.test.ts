import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runBacktestPipeline, type ArtifactReader } from './backtest.ts';
import { bytesToHex } from '../hash/canonical.ts';

const ID = (n: number) => '0x' + n.toString(16).padStart(64, '0');

function fakeReader(): ArtifactReader {
  return {
    async read(id) {
      if (id === ID(2)) return { walrusBlobId: 'DS', contentHash: bytesToHex(new Uint8Array(32).fill(0xaa)) };
      if (id === ID(3)) return { walrusBlobId: 'ST', contentHash: bytesToHex(new Uint8Array(32).fill(0xbb)) };
      throw new Error(`unexpected id ${id}`);
    },
  };
}

const fakeBacktester = {
  async run() {
    return {
      resultBlobId: 'aabbccddeeff00112233445566778899aabbccddeeff001122334455667788'.padEnd(64, '0'),
      resultContentHash: 'f'.repeat(64),
      metadata: '{"seed":42}',
      stats: { sharpe: 1, totalReturn: 0.2, maxDd: -0.1, nTrades: 3 },
    };
  },
};

test('pipeline reads artifacts, runs backtest, returns an unsigned PTB', async () => {
  const out = await runBacktestPipeline(
    {
      packageId: '0x2', memberCapId: ID(1), datasetId: ID(2), strategyId: ID(3),
      params: {}, seed: 42,
    },
    {
      reader: fakeReader(),
      backtester: fakeBacktester as any,
      walrusBlobIdToBytes: (s) => new Uint8Array(32).fill(0xcd),
    },
  );
  assert.ok(out.unsignedPtb.length > 0);
  assert.equal(out.stats.nTrades, 3);
  assert.equal(out.resultContentHash, 'f'.repeat(64));
});

test('pipeline rejects dataset === strategy before any work', async () => {
  await assert.rejects(
    () => runBacktestPipeline(
      { packageId: '0x2', memberCapId: ID(1), datasetId: ID(2), strategyId: ID(2), params: {}, seed: 1 },
      { reader: fakeReader(), backtester: fakeBacktester as any, walrusBlobIdToBytes: () => new Uint8Array(32) },
    ),
    /dataset.*strategy.*distinct/i,
  );
});
