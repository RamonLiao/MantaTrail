import { describe, it, expect, vi, beforeEach } from 'vitest';
import { aggregatorUrl, fetchBlob, __testClearCache } from './walrusBlob';

const HEX = 'ab'.repeat(32);

beforeEach(() => {
  vi.restoreAllMocks();
  vi.stubEnv('VITE_WALRUS_AGGREGATOR', 'https://agg.example');
  __testClearCache();
});

describe('walrusBlob', () => {
  it('builds the aggregator url from blobId hex (path centralized for e2e flip)', () => {
    expect(aggregatorUrl(HEX)).toMatch(/^https:\/\/agg\.example\/v1\//);
  });
  it('returns ok + bytes on 200', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array([1, 2, 3]), { status: 200 })));
    const out = await fetchBlob(HEX, { bypassCache: true });
    expect(out).toEqual({ status: 'ok', bytes: new Uint8Array([1, 2, 3]) });
  });
  it('classifies 404 as error/http (NOT tamper)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 404 })));
    const out = await fetchBlob(HEX, { bypassCache: true });
    expect(out).toMatchObject({ status: 'error', reason: 'http' });
  });
  it('classifies a thrown fetch (CORS/network) as error/network', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    const out = await fetchBlob(HEX, { bypassCache: true });
    expect(out).toMatchObject({ status: 'error', reason: 'network' });
  });
  it('caches by blobId hex — second call does not re-fetch', async () => {
    const f = vi.fn(async () => new Response(new Uint8Array([9]), { status: 200 }));
    vi.stubGlobal('fetch', f);
    await fetchBlob(HEX);
    await fetchBlob(HEX);
    expect(f).toHaveBeenCalledTimes(1);
  });
  it('bypassCache forces a fresh fetch', async () => {
    const f = vi.fn(async () => new Response(new Uint8Array([9]), { status: 200 }));
    vi.stubGlobal('fetch', f);
    await fetchBlob(HEX);
    await fetchBlob(HEX, { bypassCache: true });
    expect(f).toHaveBeenCalledTimes(2);
  });
});
