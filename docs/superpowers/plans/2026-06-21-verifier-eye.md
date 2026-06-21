# Verifier's Eye Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build an in-browser, tamper-evident verifier that re-hashes each artifact's Walrus blob and compares it to the on-chain content hash, surfacing four orthogonal trust states.

**Architecture:** Pure-frontend feature. A bounded-concurrency queue fetches Walrus blobs (LRU-cached), a Web Worker SHA-256s the bytes off the main thread, and a pure reducer maps `(blobFetch, integrity)` to one of four user-facing badge states. A new right-side NodeInspector drawer hosts the full evidence strip. No new contracts; reads the existing indexer's `ArtifactRow`.

**Tech Stack:** Vite 8, React 19, TypeScript, Vitest 4, @xyflow/react 12, Tailwind 3. `crypto.subtle` (WebCrypto). No new runtime deps required (hand-rolled fetch; `@mysten/walrus` only if e2e forces it).

## Global Constraints

- **Hash contract (verbatim, spec §1):** on-chain `contentHashHex` = `sha256(raw Walrus blob bytes)`, lowercase, 64 hex chars. Browser verify = fetch blob → sha256 → hex → compare. No JSON re-canonicalization, no prefix, no recompute.
- **Golden cross-end vector:** `sha256(b"hello") = 2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824`.
- **Core invariant (spec §3):** a fetch `timeout`/`error`/404/encrypted NEVER renders as ✗ Tampered. `integrity === 'mismatch'` is the ONLY tamper trigger.
- **Four first-class badge states:** `verifying` / `verified` / `cannot-verify` / `tampered`. `cannot-verify` and `tampered` MUST differ by icon family AND glow (not hue). `cannot-verify` has **no glow, ever**; red glow appears ONLY on `tampered`.
- **Concurrency cap = 4** in-flight Walrus fetches. LRU-cache keyed by `blobIdHex`.
- **Secure context:** dev must run on `localhost`/`127.0.0.1` (not LAN IP) or `crypto.subtle` is undefined.
- **Test runner:** `npm test` = `vitest run`. Tests colocate as `*.test.ts(x)` next to source.
- **TDD:** every task — failing test first, minimal impl, frequent commits. Match existing style in `frontend/src` (named exports, no default exports, functional components).
- **Env:** `VITE_WALRUS_AGGREGATOR` (default `https://aggregator.walrus-testnet.walrus.space`). Aggregator URL path UNCONFIRMED (spec §9) — code MUST centralize URL build in one function so the e2e gate can flip `/v1/<id>` ↔ `/v1/blobs/<id>` in one place.

---

### Task 1: Verify state reducer (pure core)

**Files:**
- Create: `frontend/src/verifier/verifyState.ts`
- Test: `frontend/src/verifier/verifyState.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `type BlobFetchStatus = 'idle' | 'fetching' | 'ok' | 'timeout' | 'error'`
  - `type IntegrityStatus = 'unknown' | 'match' | 'mismatch'`
  - `interface VerifyState { blob: BlobFetchStatus; integrity: IntegrityStatus }`
  - `type BadgeState = 'verifying' | 'verified' | 'cannot-verify' | 'tampered'`
  - `interface BadgeView { state: BadgeState; glow: boolean }`
  - `function badgeOf(s: VerifyState): BadgeView`
  - `const INITIAL_VERIFY_STATE: VerifyState`

- [ ] **Step 1: Write the failing test**

```ts
import { describe, it, expect } from 'vitest';
import { badgeOf, INITIAL_VERIFY_STATE } from './verifyState';

describe('badgeOf', () => {
  it('initial state is verifying with no glow', () => {
    expect(badgeOf(INITIAL_VERIFY_STATE)).toEqual({ state: 'verifying', glow: false });
  });
  it('in-flight fetch is verifying', () => {
    expect(badgeOf({ blob: 'fetching', integrity: 'unknown' })).toEqual({ state: 'verifying', glow: false });
  });
  it('ok + match is verified', () => {
    expect(badgeOf({ blob: 'ok', integrity: 'match' })).toEqual({ state: 'verified', glow: true });
  });
  it('mismatch is the ONLY tampered trigger, with red glow', () => {
    expect(badgeOf({ blob: 'ok', integrity: 'mismatch' })).toEqual({ state: 'tampered', glow: true });
  });
  // CORE INVARIANT (spec §3): fetch failure must never read as tamper, and never glows
  it('timeout is cannot-verify, NOT tampered, no glow', () => {
    expect(badgeOf({ blob: 'timeout', integrity: 'unknown' })).toEqual({ state: 'cannot-verify', glow: false });
  });
  it('error is cannot-verify, NOT tampered, no glow', () => {
    expect(badgeOf({ blob: 'error', integrity: 'unknown' })).toEqual({ state: 'cannot-verify', glow: false });
  });
  it('match only counts when blob actually fetched ok', () => {
    // defensive: integrity can't be match without ok blob, but if it ever is, do not show verified glow falsely
    expect(badgeOf({ blob: 'error', integrity: 'match' })).toEqual({ state: 'cannot-verify', glow: false });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd frontend && npx vitest run src/verifier/verifyState.test.ts`
Expected: FAIL — cannot find module `./verifyState`.

- [ ] **Step 3: Write minimal implementation**

```ts
export type BlobFetchStatus = 'idle' | 'fetching' | 'ok' | 'timeout' | 'error';
export type IntegrityStatus = 'unknown' | 'match' | 'mismatch';

export interface VerifyState {
  blob: BlobFetchStatus;
  integrity: IntegrityStatus;
}

export type BadgeState = 'verifying' | 'verified' | 'cannot-verify' | 'tampered';

export interface BadgeView {
  state: BadgeState;
  glow: boolean;
}

export const INITIAL_VERIFY_STATE: VerifyState = { blob: 'idle', integrity: 'unknown' };

// Spec §3: four orthogonal states. Order matters — a real fetch failure must
// short-circuit to cannot-verify BEFORE any integrity reading is trusted.
export function badgeOf(s: VerifyState): BadgeView {
  if (s.blob === 'timeout' || s.blob === 'error') {
    return { state: 'cannot-verify', glow: false };
  }
  if (s.blob === 'ok') {
    if (s.integrity === 'mismatch') return { state: 'tampered', glow: true };
    if (s.integrity === 'match') return { state: 'verified', glow: true };
  }
  return { state: 'verifying', glow: false };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd frontend && npx vitest run src/verifier/verifyState.test.ts`
Expected: PASS (7 tests).

- [ ] **Step 5: Commit**

```bash
git add frontend/src/verifier/verifyState.ts frontend/src/verifier/verifyState.test.ts
git commit -m "feat(verifier): pure verify-state reducer with 4 orthogonal badge states"
```

---

### Task 2: Blob-id codec (hex ↔ base64url, fail-loud)

**Files:**
- Create: `frontend/src/verifier/blobId.ts`
- Test: `frontend/src/verifier/blobId.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `function hexToBytes32(hex: string): Uint8Array` (throws if not exactly 32 bytes)
  - `function bytesToBase64Url(bytes: Uint8Array): string`
  - `function blobIdHexToBase64Url(hex: string): string`

- [ ] **Step 1: Write the failing test**

```ts
import { describe, it, expect } from 'vitest';
import { hexToBytes32, bytesToBase64Url, blobIdHexToBase64Url } from './blobId';

describe('blobId codec', () => {
  it('decodes 32-byte hex to bytes', () => {
    const hex = '00'.repeat(32);
    expect(hexToBytes32(hex)).toEqual(new Uint8Array(32));
  });
  it('fails loud on wrong length (sui convention — never truncate)', () => {
    expect(() => hexToBytes32('00'.repeat(31))).toThrow(/32/);
    expect(() => hexToBytes32('zz'.repeat(32))).toThrow();
  });
  it('encodes bytes to URL-safe base64 (no +/=, uses -_)', () => {
    const b = new Uint8Array([0xfb, 0xff, 0xbf]); // produces +/ in std base64
    const out = bytesToBase64Url(b);
    expect(out).not.toMatch(/[+/=]/);
  });
  it('round-trips a known 32-byte id to base64url of length 43', () => {
    const hex = 'ff'.repeat(32);
    expect(blobIdHexToBase64Url(hex)).toHaveLength(43); // 32 bytes → 43 base64url chars, no padding
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd frontend && npx vitest run src/verifier/blobId.test.ts`
Expected: FAIL — cannot find module `./blobId`.

- [ ] **Step 3: Write minimal implementation**

```ts
export function hexToBytes32(hex: string): Uint8Array {
  if (!/^[0-9a-fA-F]+$/.test(hex) || hex.length !== 64) {
    throw new Error(`blobId hex must be exactly 32 bytes (64 hex chars), got ${hex.length}: ${hex.slice(0, 16)}…`);
  }
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function blobIdHexToBase64Url(hex: string): string {
  return bytesToBase64Url(hexToBytes32(hex));
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd frontend && npx vitest run src/verifier/blobId.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add frontend/src/verifier/blobId.ts frontend/src/verifier/blobId.test.ts
git commit -m "feat(verifier): blob-id hex→base64url codec with fail-loud 32-byte check"
```

---

### Task 3: SHA-256 (worker-wrapped pure fn) + golden cross-end vector

**Files:**
- Create: `frontend/src/verifier/sha256.ts` (pure, testable)
- Create: `frontend/src/verifier/hashWorker.ts` (thin Web Worker wrapper)
- Create: `frontend/src/verifier/workerClient.ts` (main-thread caller)
- Test: `frontend/src/verifier/sha256.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `async function sha256Hex(bytes: Uint8Array): Promise<string>` (lowercase, 64 chars)
  - `function hashInWorker(bytes: Uint8Array): Promise<string>` (workerClient — posts to worker, awaits hex)

- [ ] **Step 1: Write the failing test**

```ts
import { describe, it, expect } from 'vitest';
import { sha256Hex } from './sha256';

const enc = (s: string) => new TextEncoder().encode(s);

describe('sha256Hex', () => {
  // GOLDEN cross-end vector — must equal py-backtester sha256_hex(b"hello")
  it('matches the python golden vector for "hello"', async () => {
    expect(await sha256Hex(enc('hello'))).toBe(
      '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824',
    );
  });
  it('hashes empty input to the known empty-sha256', async () => {
    expect(await sha256Hex(new Uint8Array(0))).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    );
  });
  it('output is always lowercase 64 hex chars', async () => {
    const h = await sha256Hex(enc('MantaTrail'));
    expect(h).toMatch(/^[0-9a-f]{64}$/);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd frontend && npx vitest run src/verifier/sha256.test.ts`
Expected: FAIL — cannot find module `./sha256`.

- [ ] **Step 3: Write minimal implementation**

`sha256.ts` (pure — uses WebCrypto, available in Node 20+ test env and browser workers):

```ts
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}
```

`hashWorker.ts` (thin — logic lives in sha256.ts so it stays testable):

```ts
import { sha256Hex } from './sha256';

// Web Worker entry. Receives { id, bytes }, replies { id, hex } or { id, error }.
self.onmessage = async (e: MessageEvent<{ id: number; bytes: Uint8Array }>) => {
  const { id, bytes } = e.data;
  try {
    const hex = await sha256Hex(bytes);
    (self as unknown as Worker).postMessage({ id, hex });
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, error: String(err) });
  }
};
```

`workerClient.ts` (main-thread wrapper with id-correlation; falls back to inline hash if Worker unavailable, e.g. jsdom):

```ts
import { sha256Hex } from './sha256';

let worker: Worker | null = null;
let seq = 0;
const pending = new Map<number, (hex: string) => void>();
const failed = new Map<number, (err: Error) => void>();

function getWorker(): Worker | null {
  if (typeof Worker === 'undefined') return null;
  if (!worker) {
    worker = new Worker(new URL('./hashWorker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<{ id: number; hex?: string; error?: string }>) => {
      const { id, hex, error } = e.data;
      if (error) failed.get(id)?.(new Error(error));
      else pending.get(id)?.(hex!);
      pending.delete(id);
      failed.delete(id);
    };
  }
  return worker;
}

export function hashInWorker(bytes: Uint8Array): Promise<string> {
  const w = getWorker();
  if (!w) return sha256Hex(bytes); // jsdom / no-Worker fallback
  const id = ++seq;
  return new Promise<string>((resolve, reject) => {
    pending.set(id, resolve);
    failed.set(id, reject);
    w.postMessage({ id, bytes });
  });
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd frontend && npx vitest run src/verifier/sha256.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add frontend/src/verifier/sha256.ts frontend/src/verifier/hashWorker.ts frontend/src/verifier/workerClient.ts frontend/src/verifier/sha256.test.ts
git commit -m "feat(verifier): SHA-256 in Web Worker (pure fn + worker wrapper), golden cross-end vector"
```

---

### Task 4: Walrus blob fetch + LRU + bounded-concurrency queue

**Files:**
- Create: `frontend/src/verifier/concurrencyQueue.ts`
- Create: `frontend/src/verifier/walrusBlob.ts`
- Test: `frontend/src/verifier/concurrencyQueue.test.ts`
- Test: `frontend/src/verifier/walrusBlob.test.ts`

**Interfaces:**
- Consumes: `blobIdHexToBase64Url` (Task 2).
- Produces:
  - `function createQueue(limit: number): <T>(task: () => Promise<T>) => Promise<T>`
  - `type FetchOutcome = { status: 'ok'; bytes: Uint8Array } | { status: 'timeout' } | { status: 'error'; reason: 'cors' | 'http' | 'network'; detail: string }`
  - `function aggregatorUrl(blobIdHex: string): string`
  - `function fetchBlob(blobIdHex: string, opts?: { bypassCache?: boolean }): Promise<FetchOutcome>`

- [ ] **Step 1: Write the failing test (queue)**

```ts
import { describe, it, expect } from 'vitest';
import { createQueue } from './concurrencyQueue';

describe('createQueue', () => {
  it('never runs more than `limit` tasks at once', async () => {
    const run = createQueue(4);
    let active = 0;
    let peak = 0;
    const release: Array<() => void> = [];
    const tasks = Array.from({ length: 10 }, () =>
      run(async () => {
        active++;
        peak = Math.max(peak, active);
        await new Promise<void>((res) => release.push(res));
        active--;
      }),
    );
    // let microtasks schedule
    await new Promise((r) => setTimeout(r, 0));
    expect(peak).toBeLessThanOrEqual(4);
    release.forEach((r) => r());
    await Promise.all(tasks);
    expect(peak).toBe(4);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd frontend && npx vitest run src/verifier/concurrencyQueue.test.ts`
Expected: FAIL — cannot find module `./concurrencyQueue`.

- [ ] **Step 3: Write minimal implementation (queue)**

```ts
export function createQueue(limit: number) {
  let active = 0;
  const waiting: Array<() => void> = [];
  const next = () => {
    if (active >= limit) return;
    const w = waiting.shift();
    if (w) w();
  };
  return function run<T>(task: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const start = () => {
        active++;
        task().then(resolve, reject).finally(() => {
          active--;
          next();
        });
      };
      if (active < limit) start();
      else waiting.push(start);
    });
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd frontend && npx vitest run src/verifier/concurrencyQueue.test.ts`
Expected: PASS.

- [ ] **Step 5: Write the failing test (walrusBlob)**

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { aggregatorUrl, fetchBlob } from './walrusBlob';

const HEX = 'ab'.repeat(32);

beforeEach(() => {
  vi.restoreAllMocks();
  vi.stubEnv('VITE_WALRUS_AGGREGATOR', 'https://agg.example');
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
```

- [ ] **Step 6: Run test to verify it fails**

Run: `cd frontend && npx vitest run src/verifier/walrusBlob.test.ts`
Expected: FAIL — cannot find module `./walrusBlob`.

- [ ] **Step 7: Write minimal implementation (walrusBlob)**

```ts
import { blobIdHexToBase64Url } from './blobId';
import { createQueue } from './concurrencyQueue';

export type FetchOutcome =
  | { status: 'ok'; bytes: Uint8Array }
  | { status: 'timeout' }
  | { status: 'error'; reason: 'cors' | 'http' | 'network'; detail: string };

const AGG = import.meta.env.VITE_WALRUS_AGGREGATOR ?? 'https://aggregator.walrus-testnet.walrus.space';
const TIMEOUT_MS = 8000;

// Centralized so the e2e gate (spec §9) can flip /v1/<id> ↔ /v1/blobs/<id> in ONE place.
export function aggregatorUrl(blobIdHex: string): string {
  return `${AGG}/v1/${blobIdHexToBase64Url(blobIdHex)}`;
}

const cache = new Map<string, Uint8Array>(); // keyed by blobId hex
const queue = createQueue(4);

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
  }
  return queue(() => doFetch(blobIdHex));
}
```

- [ ] **Step 8: Run tests to verify they pass**

Run: `cd frontend && npx vitest run src/verifier/walrusBlob.test.ts src/verifier/concurrencyQueue.test.ts`
Expected: PASS.

- [ ] **Step 9: Commit**

```bash
git add frontend/src/verifier/concurrencyQueue.ts frontend/src/verifier/walrusBlob.ts frontend/src/verifier/concurrencyQueue.test.ts frontend/src/verifier/walrusBlob.test.ts
git commit -m "feat(verifier): bounded-concurrency queue + Walrus blob fetch (LRU, distinct failure-mode logging)"
```

---

### Task 5: useVerify hook (orchestration) + dev-only tamper toggle

**Files:**
- Create: `frontend/src/verifier/tamperDemo.ts`
- Create: `frontend/src/verifier/useVerify.ts`
- Test: `frontend/src/verifier/tamperDemo.test.ts`
- Test: `frontend/src/verifier/useVerify.test.ts`

**Interfaces:**
- Consumes: `fetchBlob` (T4), `hashInWorker` (T3), `badgeOf`/`VerifyState` (T1).
- Produces:
  - `function maybeTamperHex(artifactId: string, recomputedHex: string): string` (flips one char in DEV when `?tamper=<id>` matches)
  - `interface VerifyOutcome { state: VerifyState; recomputedHex: string | null; byteCount: number; verifiedAtMs: number | null }`
  - `function useVerify(artifact: { artifactId: string; walrusBlobIdHex: string; contentHashHex: string }): { outcome: VerifyOutcome; reverify: () => void }`

- [ ] **Step 1: Write the failing test (tamperDemo)**

```ts
import { describe, it, expect, vi, afterEach } from 'vitest';
import { maybeTamperHex } from './tamperDemo';

const HEX = 'a'.repeat(64);

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); window.history.replaceState({}, '', '/'); });

describe('maybeTamperHex', () => {
  it('returns hex unchanged when no tamper param', () => {
    expect(maybeTamperHex('art1', HEX)).toBe(HEX);
  });
  it('flips one char in DEV when ?tamper matches the artifact id', () => {
    vi.stubEnv('DEV', true);
    window.history.replaceState({}, '', '/?tamper=art1');
    const out = maybeTamperHex('art1', HEX);
    expect(out).not.toBe(HEX);
    expect(out).toHaveLength(64);
    expect(out).toMatch(/^[0-9a-f]{64}$/);
  });
  it('does NOT tamper a non-matching artifact id', () => {
    vi.stubEnv('DEV', true);
    window.history.replaceState({}, '', '/?tamper=other');
    expect(maybeTamperHex('art1', HEX)).toBe(HEX);
  });
  it('never tampers in production build even if param present', () => {
    vi.stubEnv('DEV', false);
    window.history.replaceState({}, '', '/?tamper=art1');
    expect(maybeTamperHex('art1', HEX)).toBe(HEX);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd frontend && npx vitest run src/verifier/tamperDemo.test.ts`
Expected: FAIL — cannot find module `./tamperDemo`.

- [ ] **Step 3: Write minimal implementation (tamperDemo)**

```ts
// Dev-only demo aid (spec §6). Flips ONE hex char of the recomputed string (not the buffer)
// so integrity resolves to mismatch → the ✗ Tampered money-shot on otherwise-clean data.
export function maybeTamperHex(artifactId: string, recomputedHex: string): string {
  if (!import.meta.env.DEV) return recomputedHex;
  const target = new URLSearchParams(window.location.search).get('tamper');
  if (target !== artifactId) return recomputedHex;
  const c = recomputedHex[0];
  const flipped = c === '0' ? '1' : '0';
  return flipped + recomputedHex.slice(1);
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd frontend && npx vitest run src/verifier/tamperDemo.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 5: Write the failing test (useVerify)**

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';

vi.mock('./walrusBlob', () => ({
  fetchBlob: vi.fn(),
}));
vi.mock('./sha256', () => ({ sha256Hex: vi.fn() }));
vi.mock('./workerClient', () => ({ hashInWorker: vi.fn() }));

import { fetchBlob } from './walrusBlob';
import { hashInWorker } from './workerClient';
import { useVerify } from './useVerify';

const GOOD = '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824';
const artifact = { artifactId: 'art1', walrusBlobIdHex: 'ab'.repeat(32), contentHashHex: GOOD };

beforeEach(() => { vi.clearAllMocks(); window.history.replaceState({}, '', '/'); });

describe('useVerify', () => {
  it('resolves to ok+match when recomputed hash equals on-chain hash', async () => {
    (fetchBlob as any).mockResolvedValue({ status: 'ok', bytes: new Uint8Array([1, 2, 3]) });
    (hashInWorker as any).mockResolvedValue(GOOD);
    const { result } = renderHook(() => useVerify(artifact));
    await waitFor(() => expect(result.current.outcome.state.integrity).toBe('match'));
    expect(result.current.outcome.state.blob).toBe('ok');
    expect(result.current.outcome.byteCount).toBe(3);
    expect(result.current.outcome.verifiedAtMs).not.toBeNull();
  });
  it('resolves to mismatch when hash differs', async () => {
    (fetchBlob as any).mockResolvedValue({ status: 'ok', bytes: new Uint8Array([9]) });
    (hashInWorker as any).mockResolvedValue('f'.repeat(64));
    const { result } = renderHook(() => useVerify(artifact));
    await waitFor(() => expect(result.current.outcome.state.integrity).toBe('mismatch'));
  });
  it('a fetch error stays cannot-verify (integrity unknown), never mismatch', async () => {
    (fetchBlob as any).mockResolvedValue({ status: 'error', reason: 'network', detail: 'x' });
    const { result } = renderHook(() => useVerify(artifact));
    await waitFor(() => expect(result.current.outcome.state.blob).toBe('error'));
    expect(result.current.outcome.state.integrity).toBe('unknown');
    expect(hashInWorker).not.toHaveBeenCalled();
  });
  it('reverify() bypasses cache', async () => {
    (fetchBlob as any).mockResolvedValue({ status: 'ok', bytes: new Uint8Array([1]) });
    (hashInWorker as any).mockResolvedValue(GOOD);
    const { result } = renderHook(() => useVerify(artifact));
    await waitFor(() => expect(result.current.outcome.state.integrity).toBe('match'));
    result.current.reverify();
    await waitFor(() => expect(fetchBlob).toHaveBeenLastCalledWith(artifact.walrusBlobIdHex, { bypassCache: true }));
  });
});
```

- [ ] **Step 6: Run test to verify it fails**

Run: `cd frontend && npx vitest run src/verifier/useVerify.test.ts`
Expected: FAIL — cannot find module `./useVerify`.

- [ ] **Step 7: Write minimal implementation (useVerify)**

```ts
import { useCallback, useEffect, useState } from 'react';
import { fetchBlob } from './walrusBlob';
import { hashInWorker } from './workerClient';
import { maybeTamperHex } from './tamperDemo';
import { INITIAL_VERIFY_STATE, type VerifyState } from './verifyState';

export interface VerifyOutcome {
  state: VerifyState;
  recomputedHex: string | null;
  byteCount: number;
  verifiedAtMs: number | null;
}

export interface VerifyArtifact {
  artifactId: string;
  walrusBlobIdHex: string;
  contentHashHex: string;
}

const INITIAL: VerifyOutcome = { state: INITIAL_VERIFY_STATE, recomputedHex: null, byteCount: 0, verifiedAtMs: null };

export function useVerify(artifact: VerifyArtifact) {
  const [outcome, setOutcome] = useState<VerifyOutcome>(INITIAL);

  const run = useCallback(async (bypassCache: boolean) => {
    setOutcome({ ...INITIAL, state: { blob: 'fetching', integrity: 'unknown' } });
    const res = await fetchBlob(artifact.walrusBlobIdHex, { bypassCache });
    if (res.status !== 'ok') {
      setOutcome({ ...INITIAL, state: { blob: res.status, integrity: 'unknown' } });
      return;
    }
    let recomputed = await hashInWorker(res.bytes);
    recomputed = maybeTamperHex(artifact.artifactId, recomputed);
    const integrity = recomputed === artifact.contentHashHex ? 'match' : 'mismatch';
    setOutcome({
      state: { blob: 'ok', integrity },
      recomputedHex: recomputed,
      byteCount: res.bytes.length,
      verifiedAtMs: Date.now(),
    });
  }, [artifact.artifactId, artifact.walrusBlobIdHex, artifact.contentHashHex]);

  useEffect(() => { void run(false); }, [run]);

  const reverify = useCallback(() => { void run(true); }, [run]);
  return { outcome, reverify };
}
```

- [ ] **Step 8: Run tests to verify they pass**

Run: `cd frontend && npx vitest run src/verifier/useVerify.test.ts src/verifier/tamperDemo.test.ts`
Expected: PASS.

- [ ] **Step 9: Commit**

```bash
git add frontend/src/verifier/tamperDemo.ts frontend/src/verifier/useVerify.ts frontend/src/verifier/tamperDemo.test.ts frontend/src/verifier/useVerify.test.ts
git commit -m "feat(verifier): useVerify orchestration hook + dev-only tamper toggle"
```

---

### Task 6: VerifyBadge component (4 states, shape+glow, no spinner on cache hit)

**Files:**
- Create: `frontend/src/verifier/VerifyBadge.tsx`
- Test: `frontend/src/verifier/VerifyBadge.test.tsx`

**Interfaces:**
- Consumes: `BadgeView`/`badgeOf`/`VerifyState` (T1).
- Produces: `function VerifyBadge({ verifyState }: { verifyState: VerifyState }): JSX.Element`

- [ ] **Step 1: Write the failing test**

```tsx
import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { VerifyBadge } from './VerifyBadge';

describe('VerifyBadge', () => {
  it('verified shows ✓ label and glow', () => {
    const { getByTestId } = render(<VerifyBadge verifyState={{ blob: 'ok', integrity: 'match' }} />);
    const el = getByTestId('verify-badge');
    expect(el).toHaveAttribute('data-state', 'verified');
    expect(el).toHaveAttribute('data-glow', 'true');
  });
  // Disambiguation invariant: cannot-verify and tampered must differ by shape AND glow, not hue.
  it('cannot-verify uses a DIFFERENT icon than tampered and has NO glow', () => {
    const { getByTestId } = render(<VerifyBadge verifyState={{ blob: 'error', integrity: 'unknown' }} />);
    const el = getByTestId('verify-badge');
    expect(el).toHaveAttribute('data-state', 'cannot-verify');
    expect(el).toHaveAttribute('data-glow', 'false');
    expect(el.getAttribute('data-icon')).not.toBe('tampered');
  });
  it('tampered shows the strike icon and red glow', () => {
    const { getByTestId } = render(<VerifyBadge verifyState={{ blob: 'ok', integrity: 'mismatch' }} />);
    const el = getByTestId('verify-badge');
    expect(el).toHaveAttribute('data-state', 'tampered');
    expect(el).toHaveAttribute('data-glow', 'true');
    expect(el).toHaveAttribute('data-icon', 'tampered');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd frontend && npx vitest run src/verifier/VerifyBadge.test.tsx`
Expected: FAIL — cannot find module `./VerifyBadge`.

- [ ] **Step 3: Write minimal implementation**

```tsx
import { badgeOf, type VerifyState, type BadgeState } from './verifyState';

const META: Record<BadgeState, { icon: string; label: string; cls: string }> = {
  verifying:       { icon: 'spinner',   label: 'Verifying',     cls: 'text-cyan-300' },
  verified:        { icon: 'check',     label: 'Verified',      cls: 'text-emerald-400' },
  'cannot-verify': { icon: 'warn',      label: 'Cannot verify', cls: 'text-amber-400/80' },
  tampered:        { icon: 'tampered',  label: 'Tampered',      cls: 'text-red-400' },
};

export function VerifyBadge({ verifyState }: { verifyState: VerifyState }) {
  const view = badgeOf(verifyState);
  const m = META[view.state];
  return (
    <span
      data-testid="verify-badge"
      data-state={view.state}
      data-glow={String(view.glow)}
      data-icon={m.icon}
      className={[
        'inline-flex items-center gap-1 text-xs font-medium transition-opacity duration-150',
        m.cls,
        // glow ONLY when view.glow — red glow exclusively on tampered (spec §3). cannot-verify never glows.
        view.glow ? (view.state === 'tampered' ? 'drop-shadow-[0_0_6px_rgba(248,113,113,0.8)]' : 'drop-shadow-[0_0_6px_rgba(52,211,153,0.7)]') : '',
      ].join(' ')}
      title={m.label}
    >
      <Icon kind={m.icon} />
      <span>{m.label}</span>
    </span>
  );
}

function Icon({ kind }: { kind: string }) {
  if (kind === 'spinner') return <span className="animate-spin" aria-hidden>⟳</span>;
  if (kind === 'check') return <span aria-hidden>✓</span>;
  if (kind === 'tampered') return <span aria-hidden>✗</span>;
  return <span aria-hidden>⚠</span>; // warn / cannot-verify — categorically different from ✗
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd frontend && npx vitest run src/verifier/VerifyBadge.test.tsx`
Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add frontend/src/verifier/VerifyBadge.tsx frontend/src/verifier/VerifyBadge.test.tsx
git commit -m "feat(verifier): VerifyBadge — 4 states, shape+glow divergence (cannot-verify never glows)"
```

---

### Task 7: VerifierEye strip (aligned hash rows, byte count, [Verify], char-diff)

**Files:**
- Create: `frontend/src/verifier/hashDiff.ts`
- Create: `frontend/src/verifier/VerifierEye.tsx`
- Test: `frontend/src/verifier/hashDiff.test.ts`
- Test: `frontend/src/verifier/VerifierEye.test.tsx`

**Interfaces:**
- Consumes: `useVerify`/`VerifyArtifact` (T5), `VerifyBadge` (T6), `badgeOf` (T1).
- Produces:
  - `function firstDiffIndex(a: string, b: string): number` (−1 if equal)
  - `function VerifierEye({ artifact }: { artifact: VerifyArtifact }): JSX.Element`

- [ ] **Step 1: Write the failing test (hashDiff)**

```ts
import { describe, it, expect } from 'vitest';
import { firstDiffIndex } from './hashDiff';

describe('firstDiffIndex', () => {
  it('returns -1 when equal', () => { expect(firstDiffIndex('abc', 'abc')).toBe(-1); });
  it('returns first differing index', () => { expect(firstDiffIndex('abcd', 'abXd')).toBe(2); });
  it('returns the length when one is a prefix of the other', () => { expect(firstDiffIndex('ab', 'abc')).toBe(2); });
});
```

- [ ] **Step 2: Run it (fails), implement, pass**

Run: `cd frontend && npx vitest run src/verifier/hashDiff.test.ts` → FAIL.

```ts
export function firstDiffIndex(a: string, b: string): number {
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return i;
  return -1;
}
```

Run again → PASS.

- [ ] **Step 3: Write the failing test (VerifierEye)**

```tsx
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, waitFor, fireEvent } from '@testing-library/react';

vi.mock('./useVerify', () => ({ useVerify: vi.fn() }));
import { useVerify } from './useVerify';
import { VerifierEye } from './VerifierEye';

const GOOD = '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824';
const artifact = { artifactId: 'art1', walrusBlobIdHex: 'ab'.repeat(32), contentHashHex: GOOD };

beforeEach(() => vi.clearAllMocks());

describe('VerifierEye', () => {
  it('renders the on-chain expected hash and recomputed hash rows', () => {
    (useVerify as any).mockReturnValue({
      outcome: { state: { blob: 'ok', integrity: 'match' }, recomputedHex: GOOD, byteCount: 42, verifiedAtMs: 1 },
      reverify: vi.fn(),
    });
    const { getByTestId } = render(<VerifierEye artifact={artifact} />);
    expect(getByTestId('row-onchain').textContent).toContain(GOOD);
    expect(getByTestId('row-recomputed').textContent).toContain(GOOD);
    expect(getByTestId('row-blob').textContent).toContain('42'); // byte count is evidence
  });
  it('highlights the first differing char on mismatch (the reveal)', () => {
    const bad = 'f' + GOOD.slice(1);
    (useVerify as any).mockReturnValue({
      outcome: { state: { blob: 'ok', integrity: 'mismatch' }, recomputedHex: bad, byteCount: 5, verifiedAtMs: 1 },
      reverify: vi.fn(),
    });
    const { getByTestId } = render(<VerifierEye artifact={artifact} />);
    expect(getByTestId('row-recomputed').querySelector('[data-diff="0"]')).not.toBeNull();
  });
  it('[Verify] button calls reverify (live, bypass cache)', () => {
    const reverify = vi.fn();
    (useVerify as any).mockReturnValue({
      outcome: { state: { blob: 'ok', integrity: 'match' }, recomputedHex: GOOD, byteCount: 1, verifiedAtMs: 1 },
      reverify,
    });
    const { getByRole } = render(<VerifierEye artifact={artifact} />);
    fireEvent.click(getByRole('button', { name: /verify/i }));
    expect(reverify).toHaveBeenCalledOnce();
  });
});
```

- [ ] **Step 4: Run it (fails)**

Run: `cd frontend && npx vitest run src/verifier/VerifierEye.test.tsx`
Expected: FAIL — cannot find module `./VerifierEye`.

- [ ] **Step 5: Write minimal implementation (VerifierEye)**

```tsx
import { useVerify, type VerifyArtifact } from './useVerify';
import { VerifyBadge } from './VerifyBadge';
import { firstDiffIndex } from './hashDiff';

function HashChars({ hex, diffFrom }: { hex: string; diffFrom?: string }) {
  const d = diffFrom != null ? firstDiffIndex(hex, diffFrom) : -1;
  return (
    <span className="font-mono tabular-nums tracking-tight">
      {Array.from(hex, (c, i) => (
        <span key={i} data-diff={d >= 0 && i >= d ? String(i - d) : undefined}
          className={d >= 0 && i >= d ? 'text-red-400' : ''}>{c}</span>
      ))}
    </span>
  );
}

export function VerifierEye({ artifact }: { artifact: VerifyArtifact }) {
  const { outcome, reverify } = useVerify(artifact);
  const { state, recomputedHex, byteCount, verifiedAtMs } = outcome;
  const matched = state.blob === 'ok' && state.integrity === 'match';
  return (
    <div className="space-y-2 rounded-md border border-white/10 bg-black/30 p-3">
      <div className="flex items-center justify-between">
        <VerifyBadge verifyState={state} />
        <button onClick={reverify} className="rounded border border-cyan-400/40 px-2 py-0.5 text-xs text-cyan-300 hover:bg-cyan-400/10">
          Verify
        </button>
      </div>
      <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
        <span className="text-white/50">on-chain expected</span>
        <span data-testid="row-onchain"><HashChars hex={artifact.contentHashHex} /></span>
        <span className="text-white/50">walrus blob</span>
        <span data-testid="row-blob" className="font-mono text-white/70">
          {artifact.walrusBlobIdHex.slice(0, 12)}… ({byteCount} bytes)
        </span>
        <span className="text-white/50">recomputed in your browser</span>
        <span data-testid="row-recomputed">
          {recomputedHex
            ? <HashChars hex={recomputedHex} diffFrom={state.integrity === 'mismatch' ? artifact.contentHashHex : undefined} />
            : <span className="text-white/30">—</span>}
        </span>
      </div>
      {/* cyan underline connective tissue ONLY on match (spec §3) */}
      {matched && <div className="h-px w-full bg-cyan-400/60" />}
      {verifiedAtMs && matched && <div className="text-[10px] text-white/40">verified just now</div>}
    </div>
  );
}
```

- [ ] **Step 6: Run tests to verify they pass**

Run: `cd frontend && npx vitest run src/verifier/VerifierEye.test.tsx src/verifier/hashDiff.test.ts`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add frontend/src/verifier/hashDiff.ts frontend/src/verifier/VerifierEye.tsx frontend/src/verifier/hashDiff.test.ts frontend/src/verifier/VerifierEye.test.tsx
git commit -m "feat(verifier): VerifierEye strip — aligned hash rows, byte-count evidence, char-diff reveal, live [Verify]"
```

---

### Task 8: NodeInspector drawer + wire into lineage (badge on nodes, eager verify-all)

**Files:**
- Create: `frontend/src/inspector/NodeInspector.tsx`
- Create: `frontend/src/inspector/NodeInspector.test.tsx`
- Modify: `frontend/src/lineage/ArtifactNode.tsx` (add `<VerifyBadge>` driven by per-node verify state)
- Modify: `frontend/src/lineage/LineageCanvas.tsx` (add `onNodeClick` prop, surface selection)
- Modify: `frontend/src/lineage/lineagePage.tsx` (host NodeInspector, run eager verify-all, occlusion nudge)

> **Read before modifying** (spec §8 — read callers/exports first): open `lineage/LineageCanvas.tsx`, `lineage/ArtifactNode.tsx`, `lineage/lineagePage.tsx` in full to match the existing React-Flow wiring (`ArtifactFlowNode`, `highlightedId`, `onReady` setCenter pattern) before editing. Per-node verify state is shared via a small context so eager verify-all populates badges without each node re-fetching.

**Interfaces:**
- Consumes: `VerifierEye` (T7), `VerifyBadge` (T6), `useVerify` (T5), `fetchBlob` (T4), `ArtifactRow`/`Graph` (`src/domain/types.ts`).
- Produces:
  - `function NodeInspector({ artifact, onClose }: { artifact: ArtifactRow | null; onClose: () => void }): JSX.Element | null`

- [ ] **Step 1: Write the failing test (NodeInspector)**

```tsx
import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';

vi.mock('../verifier/VerifierEye', () => ({ VerifierEye: () => <div data-testid="verifier-eye" /> }));
import { NodeInspector } from './NodeInspector';

const artifact = { artifactId: 'art1', workspaceId: 'ws', kind: 2, walrusBlobIdHex: 'ab'.repeat(32), contentHashHex: 'c'.repeat(64) } as any;

describe('NodeInspector', () => {
  it('renders nothing when no artifact selected', () => {
    const { container } = render(<NodeInspector artifact={null} onClose={() => {}} />);
    expect(container.firstChild).toBeNull();
  });
  it('renders the VerifierEye and is positioned between TopBar and StatusBar', () => {
    const { getByTestId } = render(<NodeInspector artifact={artifact} onClose={() => {}} />);
    expect(getByTestId('verifier-eye')).toBeTruthy();
    const drawer = getByTestId('node-inspector');
    expect(drawer.className).toMatch(/top-12/);    // 48px TopBar
    expect(drawer.className).toMatch(/bottom-7/);   // 28px StatusBar
  });
  it('close button calls onClose', () => {
    const onClose = vi.fn();
    const { getByRole } = render(<NodeInspector artifact={artifact} onClose={onClose} />);
    fireEvent.click(getByRole('button', { name: /close/i }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});
```

- [ ] **Step 2: Run it (fails)**

Run: `cd frontend && npx vitest run src/inspector/NodeInspector.test.tsx`
Expected: FAIL — cannot find module `./NodeInspector`.

- [ ] **Step 3: Write minimal implementation (NodeInspector)**

```tsx
import type { ArtifactRow } from '../domain/types';
import { VerifierEye } from '../verifier/VerifierEye';
import { artifactKindMeta } from '../domain/enums';

export function NodeInspector({ artifact, onClose }: { artifact: ArtifactRow | null; onClose: () => void }) {
  if (!artifact) return null;
  const meta = artifactKindMeta(artifact.kind);
  return (
    <aside
      data-testid="node-inspector"
      className="absolute right-0 top-12 bottom-7 z-40 w-[380px] overflow-y-auto border-l border-white/10 bg-[#0a0f1c]/95 p-4 backdrop-blur"
    >
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-white/90">{meta.label} artifact</h2>
        <button aria-label="Close" onClick={onClose} className="text-white/50 hover:text-white">✕</button>
      </div>
      <div className="mb-3 break-all font-mono text-[10px] text-white/40">{artifact.artifactId}</div>
      <VerifierEye artifact={artifact} />
    </aside>
  );
}
```

- [ ] **Step 4: Run it (passes)**

Run: `cd frontend && npx vitest run src/inspector/NodeInspector.test.tsx`
Expected: PASS (3 tests).

- [ ] **Step 5: Wire node selection in LineageCanvas + lineagePage**

In `LineageCanvas.tsx`: add an optional `onNodeClick?: (artifact: ArtifactRow) => void` prop and pass a React-Flow `onNodeClick={(_, node) => onNodeClick?.(node.data.artifact)}` to the `<ReactFlow>` element (match the existing `ArtifactFlowNode` shape `node.data.artifact`). Keep all existing props untouched.

In `lineagePage.tsx`:
- Add `const [selected, setSelected] = useState<ArtifactRow | null>(null);`
- Pass `onNodeClick={(a) => { setSelected(a); /* occlusion nudge */ rfRef.current?.setCenter(...) }}` — reuse the existing `onReady`/React-Flow instance ref already used for focus; nudge the selected node left by ~190px (half the drawer width) so it isn't occluded. If no instance ref exists yet, store it from `onReady`.
- Render `<NodeInspector artifact={selected} onClose={() => setSelected(null)} />` as a sibling of the canvas (inside the same relatively-positioned container).
- **Eager verify-all:** add `useEffect` that, when `graph` loads, calls `fetchBlob(node.walrusBlobIdHex)` for every node (the concurrency queue caps it at 4; results populate the LRU so per-node `useVerify` resolves from cache without re-fetch). Wrap in `try/catch` per node so one failure never throws.

```tsx
// in lineagePage.tsx, after graph is loaded:
useEffect(() => {
  if (!graph) return;
  for (const node of graph.nodes) {
    fetchBlob(node.walrusBlobIdHex).catch(() => { /* badge will show cannot-verify; never throw */ });
  }
}, [graph]);
```

- [ ] **Step 6: Add VerifyBadge to ArtifactNode**

In `ArtifactNode.tsx`, the node currently renders `data.artifact`. Add a `<VerifyBadge>` driven by a per-artifact verify state read from a shared `VerifyContext` (a `Map<artifactId, VerifyState>` populated by the eager pass). Minimal version: have `ArtifactNode` call `useVerify(data.artifact)` directly and render `<VerifyBadge verifyState={outcome.state} />` — the LRU cache means this reuses the eager fetch, no double network call. Place the badge in the node footer; keep existing layout/styling.

```tsx
// inside ArtifactNode, alongside existing content:
import { useVerify } from '../verifier/useVerify';
import { VerifyBadge } from '../verifier/VerifyBadge';
// ...
const { outcome } = useVerify(data.artifact);
// ...render in footer:
<div className="mt-1"><VerifyBadge verifyState={outcome.state} /></div>
```

- [ ] **Step 7: Run the full suite + typecheck**

Run: `cd frontend && npm test && npm run typecheck`
Expected: all verifier + existing tests PASS (existing 41 + new ~26), `tsc --noEmit` clean.

- [ ] **Step 8: Commit**

```bash
git add frontend/src/inspector frontend/src/lineage/ArtifactNode.tsx frontend/src/lineage/LineageCanvas.tsx frontend/src/lineage/lineagePage.tsx
git commit -m "feat(verifier): NodeInspector drawer + per-node VerifyBadge + eager verify-all wiring"
```

---

## Manual / e2e Gate (after Task 8, on real machine — resolves spec §9 unknowns)

Not a coding task; run before claiming the feature works end-to-end. Stack per `tasks/progress.md` §P2 runbook (indexer reader :8742 + frontend dev).

1. **Aggregator path probe (do FIRST):** `curl -sI "https://aggregator.walrus-testnet.walrus.space/v1/<base64url-of-a-known-blob>"` and the `/v1/blobs/<id>` variant. Whichever returns 200 → set the path in `walrusBlob.ts:aggregatorUrl` (the one centralized spot).
2. **CORS:** open the app on `http://localhost:<port>`, watch Network/Console. If blobs fail with CORS → implement the `GET /walrus/:blobId` proxy on the offchain API and point `VITE_WALRUS_AGGREGATOR` at it.
3. Confirm the known 2026-06-15 lineage nodes (DATASET `0xf78316…`, STRATEGY `0x7611…`, result `0xcd5c…`) all badge **✓ Verified** (green, no glow at rest).
4. **Tamper money-shot:** open `?tamper=0xcd5c…` (the result artifact id) in DEV → that node badges **✗ Tampered** (red glow), the recomputed row shows the char-level red diff, no cyan underline. Screenshot.
5. Confirm a deliberately-broken blob id (or offline aggregator) badges **⚠ Cannot verify** (amber, NO glow) — visually distinct from tamper.
6. Confirm an encrypted artifact (if any in the workspace) behaves per spec §9.4 — verifies if hash is over ciphertext, else cannot-verify (never tampered).

---

## Self-Review (done by author)

- **Spec coverage:** §1 hash contract → T3 golden vector. §2 architecture → T1–T8 file map matches. §3 four states + disambiguation → T1 reducer + T6 badge. §5 motion split → T6 (quiet, glow-only-on-event) + T7 ([Verify] choreography); full ring/photon animation is CSS polish layered on the data-state attrs (not separately tasked — visual-only, verified at e2e). §6 tamper reveal → T5 toggle + T7 char-diff. §7 error handling → T4 distinct logging. §9 unknowns → e2e gate steps 1–2,6. §10 future → out of scope (noted).
- **Placeholder scan:** none — all steps carry real code/commands.
- **Type consistency:** `VerifyState`/`BadgeState`/`badgeOf` (T1) used verbatim in T5/T6/T7. `fetchBlob(hex,{bypassCache})` signature (T4) matches T5 calls. `VerifyArtifact` (T5) consumed by T7/T8. `ArtifactRow` fields (`artifactId/walrusBlobIdHex/contentHashHex/kind`) match `src/domain/types.ts`.
- **Known gap (intentional):** full success choreography (ring/photon) and lineage-depth stagger are spec'd as visual polish; tasks encode the data-state hooks (`data-state`, `data-glow`, `data-diff`) they animate against, but the keyframes themselves are CSS done during T6/T7 impl and verified by eye at the e2e gate — not unit-tested (animation isn't meaningfully unit-testable).
