import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WalrusClient } from './client.ts';

function mockFetch(handler: (url: string, init?: RequestInit) => Response) {
  return (url: string | URL | Request, init?: RequestInit) =>
    Promise.resolve(handler(String(url), init));
}

test('store PUTs to publisher and returns the blobId', async () => {
  let seenBody: Uint8Array | undefined;
  const c = new WalrusClient({
    publisherUrl: 'https://pub.test',
    aggregatorUrl: 'https://agg.test',
    fetchImpl: mockFetch((url, init) => {
      assert.equal(url, 'https://pub.test/v1/blobs');
      seenBody = new Uint8Array(init!.body as ArrayBuffer);
      return new Response(
        JSON.stringify({ newlyCreated: { blobObject: { blobId: 'BLOB123' } } }),
        { status: 200 },
      );
    }),
  });
  const id = await c.store(new Uint8Array([1, 2, 3]));
  assert.equal(id, 'BLOB123');
  assert.deepEqual(seenBody, new Uint8Array([1, 2, 3]));
});

test('store reads blobId from alreadyCertified shape', async () => {
  const c = new WalrusClient({
    publisherUrl: 'https://pub.test', aggregatorUrl: 'https://agg.test',
    fetchImpl: mockFetch(() =>
      new Response(JSON.stringify({ alreadyCertified: { blobId: 'OLD9' } }), { status: 200 })),
  });
  assert.equal(await c.store(new Uint8Array([9])), 'OLD9');
});

test('fetch GETs from aggregator and returns bytes; second call hits LRU (no fetch)', async () => {
  let calls = 0;
  const c = new WalrusClient({
    publisherUrl: 'https://pub.test', aggregatorUrl: 'https://agg.test',
    fetchImpl: mockFetch((url) => {
      calls++;
      assert.equal(url, 'https://agg.test/v1/blobs/BLOB123');
      return new Response(new Uint8Array([7, 7, 7]), { status: 200 });
    }),
  });
  assert.deepEqual(await c.fetch('BLOB123'), new Uint8Array([7, 7, 7]));
  assert.deepEqual(await c.fetch('BLOB123'), new Uint8Array([7, 7, 7]));
  assert.equal(calls, 1); // cached
});

test('store throws loud on non-200', async () => {
  const c = new WalrusClient({
    publisherUrl: 'https://pub.test', aggregatorUrl: 'https://agg.test',
    fetchImpl: mockFetch(() => new Response('nope', { status: 500 })),
  });
  await assert.rejects(() => c.store(new Uint8Array([1])), /walrus store failed: 500/);
});

test('fetch throws loud on non-200', async () => {
  const c = new WalrusClient({
    publisherUrl: 'https://pub.test', aggregatorUrl: 'https://agg.test',
    fetchImpl: mockFetch(() => new Response('gone', { status: 404 })),
  });
  await assert.rejects(() => c.fetch('X'), /walrus fetch failed: 404/);
});
