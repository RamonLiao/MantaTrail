# Verifier's Eye — Design Spec (Frontend P3)

> Status: approved 2026-06-21. Track: Walrus / MantaTrail. Scope: **Verifier's Eye only**.
> zkLogin + gas (sponsored/faucet) is split out to **P3b** (separate spec → plan).

## 0. Goal & Scope

Verifier's Eye is the brand's "prove" half of *"Every backtest leaves a trail you can prove."*
It re-derives, **in the browser**, the integrity of each artifact's Walrus blob against the
on-chain content hash, and surfaces a tamper-evident, three-state evidence display.

**In scope**
- Per-artifact in-browser verification: fetch Walrus blob → SHA-256 (Web Worker) → compare to on-chain hash.
- Three orthogonal states (kill the boolean `verified`): on-chain / blob-fetch / integrity.
- Eager verify-all of visible DAG nodes via a bounded-concurrency queue + LRU cache.
- Compact `<VerifyBadge>` on nodes + full `<VerifierEye>` 3-row strip in a new node-detail drawer.
- Dev-only tamper demo to showcase the ✗ Tampered state.

**Out of scope (this spec)**
- zkLogin session, sponsored/faucet gas → **P3b**.
- Re-running the backtest computation. Verification is **blob integrity**, not recompute-of-logic.
- Real on-chain tampered fixture (see §9 Future / GTM).

## 1. Hash Byte Contract (confirmed from code)

The on-chain `content_hash` is `sha256(raw Walrus blob bytes)` for **every** artifact kind:

- `py-backtester/quantlab_backtester/app.py:16-18` — `_verify`: `actual = sha256_hex(walrus.fetch(blob_id))` (dataset & strategy).
- `app.py:42-45` — result: `result_blob_id = walrus.store(payload)`; `result_content_hash = sha256_hex(payload)`.

Therefore browser verification is exactly: **fetch the blob bytes → `sha256` → lowercase hex → compare**.
No JSON re-canonicalization, no prefix, no recompute. The blob stored on Walrus *is* the hashed bytes.

- Algorithm: SHA-256. Output: 64-char lowercase hex (32 bytes).
- On-chain expected hex comes from the indexer (`ArtifactRow.contentHashHex`, already lowercase 64-char).
- Golden cross-end vector (locks the contract): `sha256(b"hello") = 2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824`
  (matches `py-backtester/tests/test_hashing.py`). The browser worker MUST reproduce this for the same input bytes.

## 2. Architecture

Pure frontend feature. External deps: Walrus public testnet aggregator + the existing indexer (no new services).

```
frontend/src/
  verifier/
    walrusBlob.ts       # blobId hex→base64url; fetch by id; LRU cache; bounded-concurrency queue
    hashWorker.ts        # Web Worker: crypto.subtle.digest('SHA-256', bytes) → hex
    workerClient.ts      # main-thread wrapper: post bytes to worker, await hex (with id correlation)
    verifyState.ts       # PURE: 3 orthogonal states + reducer (no IO, unit-tested)
    useVerify.ts         # per-artifact hook: orchestrate fetch→hash→compare → VerifyResult
    useVerifyAll.ts      # eager enqueue of all visible nodes through the shared queue
    VerifyBadge.tsx      # compact badge (mounted on ArtifactNode)
    VerifierEye.tsx      # full 3-row evidence strip (mounted in the inspector drawer)
  inspector/
    NodeInspector.tsx    # NEW: click node → right-side drawer (VerifierEye + artifact meta)
```

### Component contracts
- `walrusBlob.ts`: `fetchBlob(blobIdHex): Promise<Uint8Array>` — converts hex→32B→base64url, fetches
  `${VITE_WALRUS_AGGREGATOR}/v1/blobs/<base64url>`, LRU-cached by blobIdHex, routed through a queue
  capped at `concurrency=4`. Fail-loud if blobId hex ≠ 32 bytes (sui project convention).
- `hashWorker.ts` + `workerClient.ts`: off-main-thread SHA-256. One-shot `crypto.subtle.digest`
  (blobs are KB-scale → streaming is YAGNI). Returns 64-char lowercase hex.
- `verifyState.ts`: pure reducer over the three states below. No fetch, no worker — fully unit-testable.
- `useVerify.ts`: drives one artifact's verification, returns `VerifyResult`.
- `useVerifyAll.ts`: on DAG load, enqueues every visible node; the shared queue throttles to 4 in-flight.

## 3. Three Orthogonal States (§8.1 P0 — kill the boolean)

```ts
type OnChainStatus   = 'indexed';                                  // artifact exists in indexer (always true here)
type BlobFetchStatus = 'idle' | 'fetching' | 'ok' | 'timeout' | 'error';
type IntegrityStatus = 'unknown' | 'match' | 'mismatch';
interface VerifyResult { onChain: OnChainStatus; blob: BlobFetchStatus; integrity: IntegrityStatus; }
```

**Invariant (the whole point):** a fetch `timeout` / `error` / 404 NEVER renders as ✗ Tampered.
- `integrity === 'mismatch'` → red ✗ **Tampered** (sha256 differs).
- `blob ∈ {timeout,error}` → amber/grey **"cannot verify"** (network/CORS, integrity stays `unknown`).
- `blob === 'ok' && integrity === 'match'` → green ✓ **Verified**.
- `fetching` / `unknown` → spinner ⟳ **Verifying**.

The three states are surfaced separately; they are never collapsed into a single `verified` flag.

### VerifierEye 3-row strip (full)
```
on-chain expected : 0x<contentHashHex>          [indexed]
walrus blob        : <blobId>  (<N> bytes)        [ok | timeout | error]
client recomputed  : 0x<recomputedHex>            [✓ match | ✗ mismatch | —]
```
`VerifyBadge` is the compact form (dot + state word) for nodes/rows; it only shows cached results.

## 4. Data Flow (single artifact)

1. `walrusBlobIdHex` (indexer, hex of 32B) → `hex→Uint8Array(32)` → `toBase64Url` → aggregator URL.
2. `fetchBlob` pulls bytes through the bounded queue (concurrency 4), LRU-cached by blobId.
3. bytes → Web Worker `crypto.subtle.digest('SHA-256')` → 64-char hex.
4. compare `recomputedHex === contentHashHex` → `integrity = match | mismatch`.

## 5. Eager verify-all + scheduling

On DAG load, `useVerifyAll` enqueues all visible nodes. The shared queue runs at most **4** fetches
concurrently (avoids hammering / CORS rate-limit on the public aggregator). LRU cache prevents
re-fetch on React re-render. Badges light up live; canvas render is never blocked (hashing off main thread).

## 6. Tamper Demo (dev-only)

`?tamper=<artifactId>` query param, gated by `import.meta.env.DEV`. When active and matching, the
verifier flips one byte of the recomputed hex **before** compare → forces `integrity = mismatch` → red ✗.
Production builds never read the param. This is purely a demo aid to show the ✗ state on otherwise-clean data.

## 7. Error Handling

- Aggregator CORS / network failure → `blob = error`, loud `console.error`, badge amber. Integrity stays `unknown`.
- Worker exception → promise rejects; hook marks `blob`/integrity unresolved, UI shows "cannot verify", no crash.
- blobId hex ≠ 32 bytes → fail-loud throw (sui project convention; never silently truncate).
- Aggregator returns 500 / HTML / wrong content-type → treated as `error`, not `mismatch`.

## 8. Testing (Rule 9 — encode WHY)

- `verifyState` reducer (pure): **fetch-error ≠ tamper** (the core invariant); `unknown → match/mismatch`
  transitions; `match` only when `blob === 'ok'`.
- **Golden cross-end vector**: browser worker hashes `b"hello"` → must equal the py `2cf24dba…` digest
  (locks the byte contract across Python ↔ browser).
- Queue concurrency: never more than 4 in-flight; LRU returns cached bytes without re-fetch.
- Tamper toggle: flips to `mismatch` only under `import.meta.env.DEV`; prod path ignores the param.
- blobId hex→base64url round-trip correctness (and 32-byte fail-loud).
- Monkey: empty blob, large blob, aggregator 500/HTML body, malformed blobId, blob bytes that hash ≠ on-chain.

## 9. Flagged Real-Machine Unknown + Fallback

**CORS on the public Walrus testnet aggregator from a browser is UNPROVEN.** The offchain reader fetches
server-side, so cross-origin browser access is untested. Resolve at the e2e gate.
- **Fallback if aggregator blocks CORS:** add `GET /walrus/:blobId` proxy to the offchain API
  (already has `@fastify/cors`); browser fetches via the proxy. `VITE_WALRUS_AGGREGATOR` switches
  between the public aggregator and the proxy base URL without touching verifier logic.

Env: `VITE_WALRUS_AGGREGATOR` (default public testnet aggregator
`https://aggregator.walrus-testnet.walrus.space`).

## 10. Future / GTM (deferred, not this spec)

- **Real tampered fixture**: mint an on-chain artifact whose `content_hash` deliberately ≠ its blob, so
  the ✗ Tampered state arises authentically (no dev toggle). Upgrade path for GTM/marketing demos.
- Streaming hash + bytes-processed meter (only if real blobs ever become MB-scale).
```
