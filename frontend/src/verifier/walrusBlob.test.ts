import { describe, it, expect, vi, beforeEach } from 'vitest';
import { aggregatorUrl, fetchBlob, __testClearCache } from './walrusBlob';

const HEX = 'ab'.repeat(32);

beforeEach(() => {
  vi.restoreAllMocks();
  vi.stubEnv('VITE_WALRUS_AGGREGATOR', 'https://agg.example');
  __testClearCache();
});

describe('walrusBlob', () => {
  it('builds the aggregator url from blobId hex on the confirmed /v1/blobs/ route', () => {
    // e2e-confirmed (2026-06-22): aggregator serves blobs at /v1/blobs/<base64url>, not /v1/<id>.
    expect(aggregatorUrl(HEX)).toMatch(/^https:\/\/agg\.example\/v1\/blobs\/[A-Za-z0-9_-]{43}$/);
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
  it('dedups concurrent in-flight fetches for the same blobId (single network call)', async () => {
    let resolve!: (r: Response) => void;
    const f = vi.fn(() => new Promise<Response>((res) => { resolve = res; }));
    vi.stubGlobal('fetch', f);
    const p1 = fetchBlob(HEX);
    const p2 = fetchBlob(HEX);
    resolve(new Response(new Uint8Array([7]), { status: 200 }));
    const [o1, o2] = await Promise.all([p1, p2]);
    expect(f).toHaveBeenCalledTimes(1);
    expect(o1).toEqual({ status: 'ok', bytes: new Uint8Array([7]) });
    expect(o2).toEqual({ status: 'ok', bytes: new Uint8Array([7]) });
  });
});
