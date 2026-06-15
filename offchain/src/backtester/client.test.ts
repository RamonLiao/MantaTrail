import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BacktesterClient } from './client.ts';

test('run POSTs the request and returns the parsed response', async () => {
  let seen: any;
  const c = new BacktesterClient({
    baseUrl: 'https://bt.test',
    fetchImpl: async (url, init) => {
      assert.equal(String(url), 'https://bt.test/run');
      seen = JSON.parse(init!.body as string);
      return new Response(JSON.stringify({
        result_blob_id: 'R1', result_content_hash: 'a'.repeat(64),
        metadata: '{"seed":42}',
        stats: { sharpe: 1.2, total_return: 0.3, max_dd: -0.1, n_trades: 4 },
      }), { status: 200 });
    },
  });
  const out = await c.run({
    datasetBlobId: 'DS', datasetContentHash: 'b'.repeat(64),
    strategyBlobId: 'ST', strategyContentHash: 'c'.repeat(64),
    params: {}, seed: 42,
  });
  assert.equal(seen.dataset_blob_id, 'DS');
  assert.equal(seen.seed, 42);
  assert.equal(out.resultBlobId, 'R1');
  assert.equal(out.stats.nTrades, 4);
});

test('run throws loud on 422 tamper', async () => {
  const c = new BacktesterClient({
    baseUrl: 'https://bt.test',
    fetchImpl: async () => new Response(JSON.stringify({ detail: 'dataset hash mismatch' }), { status: 422 }),
  });
  await assert.rejects(
    () => c.run({ datasetBlobId: 'DS', datasetContentHash: 'x', strategyBlobId: 'ST', strategyContentHash: 'y', params: {}, seed: 0 }),
    /backtester 422: dataset hash mismatch/,
  );
});
