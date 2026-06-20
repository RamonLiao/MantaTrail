import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildServer } from './server.ts';

const ID = (n: number) => '0x' + n.toString(16).padStart(64, '0');

const fakePipeline = async () => ({
  unsignedPtb: '{"version":2}',
  resultBlobId: 'R1',
  resultContentHash: 'f'.repeat(64),
  stats: { sharpe: 1, totalReturn: 0.2, maxDd: -0.1, nTrades: 3 },
});

test('POST /backtest/run returns unsignedPtb (prod mode)', async () => {
  const app = buildServer({ runPipeline: fakePipeline });
  const res = await app.inject({
    method: 'POST', url: '/backtest/run',
    payload: { datasetId: ID(2), strategyId: ID(3), params: {}, seed: 42 },
  });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().unsignedPtb, '{"version":2}');
  await app.close();
});

test('POST /backtest/run 400 on missing datasetId', async () => {
  const app = buildServer({ runPipeline: fakePipeline });
  const res = await app.inject({
    method: 'POST', url: '/backtest/run', payload: { strategyId: ID(3), seed: 1 },
  });
  assert.equal(res.statusCode, 400);
  await app.close();
});

test('POST /backtest/run includes network, expectedTargets, summary', async () => {
  const app = buildServer({
    packageId: '0xPKG',
    runPipeline: async () => ({
      unsignedPtb: '{}', resultBlobId: 'b', resultContentHash: 'h',
      stats: { sharpe: 1, totalReturn: 0, maxDd: 0, nTrades: 0 } as any,
    }),
  });
  const res = await app.inject({
    method: 'POST', url: '/backtest/run',
    payload: { datasetId: '0xd', strategyId: '0xs' },
  });
  assert.equal(res.statusCode, 200);
  const b = res.json();
  assert.equal(b.network, 'testnet');
  assert.deepEqual(b.expectedTargets, [
    '0xPKG::artifact::mint',
    '0xPKG::lineage::add_edge',
    '0x2::transfer::public_freeze_object',
  ]);
  assert.equal(typeof b.summary, 'string');
  assert.equal(b.unsignedPtb, '{}'); // existing fields preserved
  await app.close();
});

test('POST /backtest/run 422 when pipeline raises tamper', async () => {
  const app = buildServer({
    runPipeline: async () => { throw new Error('backtester 422: dataset hash mismatch'); },
  });
  const res = await app.inject({
    method: 'POST', url: '/backtest/run',
    payload: { datasetId: ID(2), strategyId: ID(3), params: {}, seed: 1 },
  });
  assert.equal(res.statusCode, 422);
  await app.close();
});
