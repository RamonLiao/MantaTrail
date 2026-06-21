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

**NodeInspector geometry/interaction:** right drawer ~360–400px, positioned `top:48px; bottom:28px`
(between TopBar and StatusBar — NOT full-height, must not overlap StatusBar). Opens on node click,
z above canvas. When the selected node sits near the right edge, **nudge it left** (setCenter, keep
viewport discipline per design-system §8.1.7) so it isn't occluded by its own drawer. Opening the drawer
reads cached verify state only — it never triggers a fetch.

### Component contracts
- `walrusBlob.ts`: `fetchBlob(blobIdHex): Promise<Uint8Array>` — converts hex→32B→base64url, fetches
  the aggregator blob URL (path UNCONFIRMED — see §9; likely `/v1/<base64url>`, possibly
  `/v1/blobs/<base64url>`), LRU-cached by blobIdHex, routed through a queue capped at `concurrency=4`.
  Fail-loud if blobId hex ≠ 32 bytes (sui project convention). **Alternative under evaluation:**
  `@mysten/walrus` `WalrusClient.readBlob(blobId)` — sidesteps the path/encoding uncertainty IF it is
  browser-compatible (verify at impl; some SDK paths assume Node fetch). Decide at e2e (§9).
- **Secure-context requirement:** `crypto.subtle` is only defined in secure contexts. Dev server MUST
  run on `localhost` or `127.0.0.1` (both secure), NOT a bare LAN IP like `192.168.x.x` (worker throws).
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

There are **four** first-class, user-distinguishable badge states (not three — `cannot-verify` is
terminal, NOT a flavor of "verifying"; a spinner on a timeout is a lie):

| Badge state | Trigger | Icon (shape) | Color | Glow |
|---|---|---|---|---|
| ⟳ **Verifying** | `fetching` / `unknown` (in-flight under threshold) | spinner | cyan | none |
| ✓ **Verified** | `blob=ok && integrity=match` | check / dot | `--ok` | success-event only, decays to flat dot |
| ⚠ **Cannot verify** | `blob ∈ {timeout,error}` (incl. CORS/404/encrypted) | ⚠ / `—` (broken) | grey/amber | **NONE, ever** |
| ✗ **Tampered** | `integrity=mismatch` | ✗ / strike (terminal) | `--danger` | **red glow (only here)** |

**Disambiguation rule (CRITICAL, do not rely on hue):** Tampered and Cannot-verify MUST differ by
*icon family* AND *glow*, not just amber-vs-red (≈8% of users can't separate the hues). Tamper = ✗/strike
+ red glow; cannot-verify = ⚠/— flat, **no glow at all**. The glow asymmetry is what stops a network blip
from reading as fraud. Internally `timeout` vs `error` stay distinct (for logging), but collapse to the
single "Cannot verify" badge in the UI (no two near-identical amber states).

The states are surfaced separately; never collapsed into a single boolean `verified`.

### VerifierEye 3-row strip (full)
The two hash rows render as **tabular monospace, char-by-char vertically aligned (same x-origin)** so a
match reads as visual *congruence* and a mismatch literally shows diverging glyphs — this is the
distinctive "two independent computations agree" assertion, not a generic form. On match, a **cyan
underline** ties the two rows (connective tissue from old §2.6).
```
on-chain expected            : 0x<contentHashHex>      [indexed]
walrus blob                  : <blobId>  (<N> bytes)    [ok | cannot-verify]
recomputed in your browser   : 0x<recomputedHex>        [✓ match | ✗ mismatch | —]
                                ───────── (cyan underline on match)
```
Row 3 label leads with liveness ("recomputed in your browser") + a "verified Ns ago" timestamp — the
trust is that *we* recomputed in *their* browser just now, vs a server checkmark. Byte count in row 2 is
evidence (count-up as bytes arrive), not decoration.

`VerifyBadge` is the compact form (dot + state word) for nodes/rows; it only shows cached results and
never triggers a fetch.

## 4. Data Flow (single artifact)

1. `walrusBlobIdHex` (indexer, hex of 32B) → `hex→Uint8Array(32)` → `toBase64Url` → aggregator URL.
2. `fetchBlob` pulls bytes through the bounded queue (concurrency 4), LRU-cached by blobId.
3. bytes → Web Worker `crypto.subtle.digest('SHA-256')` → 64-char hex.
4. compare `recomputedHex === contentHashHex` → `integrity = match | mismatch`.

## 5. Eager verify-all + scheduling

On DAG load, `useVerifyAll` enqueues all visible nodes. The shared queue runs at most **4** fetches
concurrently (avoids hammering / CORS rate-limit on the public aggregator). LRU cache prevents
re-fetch on React re-render. Badges light up live; canvas render is never blocked (hashing off main thread).

### Motion contexts (must be split — avoid dense-DAG popcorn)
- **Eager/background verify-all** → **quiet** resolve: spinner→flat dot cross-fade (~160ms), **no ring,
  no photon, no glow**. A verified dot at rest is a small `--ok` dot, glow only fires on the success
  *event* then decays. Stagger resolves by lineage depth so badges settle as a wave down the trail.
- **Full success choreography** (ring draw / checkmark / ~1.1s) is reserved for (a) user-initiated
  single `[Verify]` in the drawer and (b) the newly-arrived backtest node. Never fire it per-node on
  verify-all (that's N rings at once = the opposite of scarce-complexity).
- **Cache-hit:** no spinner flash. Below the §3.6 600ms threshold or on cache hit, go straight to the
  resolved badge; the ⟳ spinner only shows for genuine in-flight fetches past the threshold.

### On-demand re-verify ([Verify] button)
The cache serves the background path. The drawer's `[Verify]` button **bypasses cache and re-runs live**
with the full success choreography — the "watch me do it again" affordance that turns "trust me" into
"watch me." Opening the drawer itself only reads cached state (never triggers a fetch).

## 6. Tamper Demo (dev-only)

`?tamper=<artifactId>` query param, gated by `import.meta.env.DEV`. When active and matching, the
verifier flips one **character of the recomputed hex string** (not the ArrayBuffer) **before** compare →
forces `integrity = mismatch`. Production builds never read the param.

**The reveal is the money shot — spec it as animation, not a boolean swap.** Row 3 scans the recomputed
hex left-to-right and visibly **fails to match at the first differing char** (that char goes red,
char-level diff), the cyan underline never completes, then the badge resolves to ✗ Tampered with the red
glow. The user *watches it catch the lie* — not an instant red ✗. (No generic shake; align with design
system §3.6 tamper finale: edge extinguish + counter-flow displacement if present.)

## 7. Error Handling

- Aggregator CORS / network failure → `blob = error`, loud `console.error`, badge "cannot verify". Integrity stays `unknown`.
- **Distinguish failure modes in logs** so the proxy switch is self-diagnosing: CORS-block (opaque/network
  error, no status) vs HTTP 404 (blob absent) vs 5xx/HTML (aggregator bad) — all map to the one UI badge,
  but log distinctly. Without this, "everything cannot-verify" hides whether it's CORS vs wrong path vs down.
- Worker exception → promise rejects; hook marks `blob`/integrity unresolved, UI shows "cannot verify", no crash.
- blobId hex ≠ 32 bytes → fail-loud throw (sui project convention; never silently truncate).
- Aggregator returns 500 / HTML / wrong content-type → treated as `error`, not `mismatch`.

## 8. Testing (Rule 9 — encode WHY)

- `verifyState` reducer (pure): **fetch-error ≠ tamper** (the core invariant); `unknown → match/mismatch`
  transitions; `match` only when `blob === 'ok'`; `timeout`/`error` both resolve to the single
  **cannot-verify** badge with **no glow** (assert the badge state, not just color — the disambiguation rule).
- **Golden cross-end vector**: browser worker hashes `b"hello"` → must equal the py `2cf24dba…` digest
  (locks the byte contract across Python ↔ browser).
- Queue concurrency: never more than 4 in-flight; LRU returns cached bytes without re-fetch.
- `[Verify]` button bypasses cache (forces a fresh fetch) while background path uses cache; cache-hit
  shows no spinner flash.
- Tamper toggle: flips to `mismatch` only under `import.meta.env.DEV`; prod path ignores the param.
- blobId hex→base64url round-trip correctness (and 32-byte fail-loud).
- Monkey: empty blob, large blob, aggregator 500/HTML body, malformed blobId, blob bytes that hash ≠ on-chain.

## 9. Flagged Real-Machine Unknown + Fallback

Resolve ALL of these at the e2e gate (live curl + browser) before relying on the feature:

1. **Aggregator URL path** — `/v1/<base64url>` vs `/v1/blobs/<base64url>`. UNCONFIRMED. Live-curl a known
   blobId against `https://aggregator.walrus-testnet.walrus.space` first. Wrong path → silent all-404.
2. **CORS from browser** — the offchain reader fetches server-side, so cross-origin browser access is
   untested. If blocked, the proxy fallback is **mandatory, not optional**.
3. **`@mysten/walrus` `WalrusClient.readBlob` browser-compat** — if it works in-browser, prefer it over
   hand-rolled fetch (handles #1/#2). Verify it doesn't assume Node fetch.
4. **Encrypted (Seal) artifacts** — §1 says on-chain hash is over the raw stored blob bytes, so a
   Seal-encrypted blob should still verify (sha256 over ciphertext). CONFIRM. If an encrypted artifact
   can't be verified client-side, that's a legit 4th "cannot verify (encrypted)" reason that MUST render
   as cannot-verify (no glow), never as ✗ Tampered.

**Fallback if aggregator blocks CORS / path differs:** add `GET /walrus/:blobId` proxy to the offchain API
(already has `@fastify/cors`); browser fetches via the proxy. `VITE_WALRUS_AGGREGATOR` switches between the
public aggregator and the proxy base URL without touching verifier logic.

Env: `VITE_WALRUS_AGGREGATOR` (default public testnet aggregator
`https://aggregator.walrus-testnet.walrus.space`).

## 10. Future / GTM (deferred, not this spec)

- **Real tampered fixture**: mint an on-chain artifact whose `content_hash` deliberately ≠ its blob, so
  the ✗ Tampered state arises authentically (no dev toggle). Upgrade path for GTM/marketing demos.
- Streaming hash + bytes-processed meter (only if real blobs ever become MB-scale).
```
