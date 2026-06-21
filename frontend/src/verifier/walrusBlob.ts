import { blobIdHexToBase64Url } from './blobId';
import { createQueue } from './concurrencyQueue';

export type FetchOutcome =
  | { status: 'ok'; bytes: Uint8Array }
  | { status: 'timeout' }
  | { status: 'error'; reason: 'cors' | 'http' | 'network'; detail: string };

const TIMEOUT_MS = 8000;

// Centralized so the e2e gate (spec §9) can flip /v1/<id> ↔ /v1/blobs/<id> in ONE place.
// e2e probe (2026-06-22): `/v1/<id>` → bare 404 (route absent); `/v1/blobs/<id>` → structured
// JSON BLOB_NOT_FOUND (route present). Walrus 1.50 aggregator path is `/v1/blobs/<id>`.
export function aggregatorUrl(blobIdHex: string): string {
  const agg = import.meta.env.VITE_WALRUS_AGGREGATOR ?? 'https://aggregator.walrus-testnet.walrus.space';
  return `${agg}/v1/blobs/${blobIdHexToBase64Url(blobIdHex)}`;
}

const cache = new Map<string, Uint8Array>(); // keyed by blobId hex
const inflight = new Map<string, Promise<FetchOutcome>>();
const queue = createQueue(4);

// Test-only: reset the in-memory LRU between tests. Tree-shaken from prod (unused at runtime).
export function __testClearCache() {
  cache.clear();
  inflight.clear();
}

async function doFetch(blobIdHex: string): Promise<FetchOutcome> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(aggregatorUrl(blobIdHex), { signal: ctrl.signal });
    if (!res.ok) {
      console.error(`[verifier] walrus http ${res.status} for ${blobIdHex.slice(0, 12)}…`);
      return { status: 'error', reason: 'http', detail: `HTTP ${res.status}` };
    }
    const bytes = new Uint8Array(await res.arrayBuffer());
    cache.set(blobIdHex, bytes);
    return { status: 'ok', bytes };
  } catch (err) {
    if (ctrl.signal.aborted) return { status: 'timeout' };
    // A thrown fetch in a browser is opaque — could be CORS or network. Log distinctly (spec §7).
    console.error(`[verifier] walrus fetch threw (CORS or network) for ${blobIdHex.slice(0, 12)}…`, err);
    return { status: 'error', reason: 'network', detail: String(err) };
  } finally {
    clearTimeout(timer);
  }
}

export function fetchBlob(blobIdHex: string, opts?: { bypassCache?: boolean }): Promise<FetchOutcome> {
  if (!opts?.bypassCache) {
    const hit = cache.get(blobIdHex);
    if (hit) return Promise.resolve({ status: 'ok', bytes: hit });
    const pending = inflight.get(blobIdHex);
    if (pending) return pending;
  }
  const p = queue(() => doFetch(blobIdHex)).finally(() => inflight.delete(blobIdHex));
  if (!opts?.bypassCache) inflight.set(blobIdHex, p);
  return p;
}
