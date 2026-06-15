# QuantLab Off-chain Stack — Design

> Date: 2026-06-14 · Track: Walrus (Sui Overflow 2026) · Status: approved for planning
> Builds on: deployed NEW package `0x94b76f…b3b3` (R4-fixed), existing `offchain/src/commit_backtest.ts` PTB builder.
> Source PRD: `BUSINESS_SPEC.md`, system spec `docs/specs/2026-05-30-quantlab-system-spec.md`.

## 1. Goal & Scope

Wire the existing `buildCommitBacktest` PTB builder into a complete end-to-end backtest
pipeline: ingest an on-chain dataset → run vectorbt → store the result on Walrus →
return an **unsigned** `commit_backtest` PTB the user's wallet signs.

### In scope (this plan)
- Walrus client — `store(bytes)→blobId` / `fetch(blobId)→bytes` + LRU cache.
- Python FastAPI backtest service — vectorbt; synchronous endpoint, queue interface reserved.
- Node thin API — builds **unsigned** PTBs (non-custodial), exposes REST.
- Canonical hashing + cross-language determinism contract.
- Test-signer adapter — dev/demo signs with deployer key to run e2e; production path returns unsigned PTB.

### Out of scope (later plans)
- Indexer (gRPC events), frontend, zkLogin.
- Researcher / Reviewer / Compliance agents.
- Seal encryption of result blobs + marketplace UI flow (Seal stays on a cut-able parallel track per spec §3.3).

## 2. Design Decisions (settled)

| # | Decision | Why |
|---|----------|-----|
| D1 | **REST + return unsigned PTB** is the production path; server never holds user keys | PRD **G3 non-custodial** (spec L39); revenue model assumes user pays own gas/Walrus (BUSINESS_SPEC §10); non-repudiation underpins the "proof not trust-us" pitch (§90-91) |
| D2 | PTB builder is a **pure function**; signing is an injected `Signer` adapter | Same `commit_backtest` builder serves production (unsigned) and dev/demo (test-signer). No "demo ≠ prod" tech debt; mirrors existing `dry_run_commit_backtest.ts` |
| D3 | Backtester is a **standalone Python FastAPI service**, not a subprocess | Backtest is the only heavy compute (multi-TB tick data, sweeps); must scale/deploy independently from the thin Node API. Clean language boundary, versioned JSON contract |
| D4 | Endpoint **synchronous now**, async job (`202 + jobId`) interface reserved | Demo data is small (sub-second). API contract designed so sync→queue swap doesn't change the contract. No Redis/BullMQ in MVP (spec §7.2: "Redis only if time permits") |
| D5 | **Python service uploads the result blob** to Walrus | It holds the result bytes — avoids shipping a large payload back across the process boundary. Returns `{blob_id, content_hash, metadata}` |
| D6 | **Strategy passed by blob_id**, fetched + hash-verified by py service (same path as dataset) | PRD §6 "uniform verification path"; both inputs verified `sha256(blob)==artifact.content_hash` before the run |
| D7 | **Result blob plaintext** in this plan; Seal deferred | Cut-able parallel track. `buildCommitBacktest` already supports `encrypted`/`sealId` params → no interface change when Seal is added later |
| D8 | On-chain object reads go through **gRPC**, NOT JSON-RPC | Protocol 124: JSON-RPC deprecated, Quorum Driver disabled, **removed April 2026** (now past). progress.md already mandates "gRPC primary". Confirm `@mysten/sui` gRPC client API via `sui-docs-query` at impl time |
| D9 | Unsigned PTB returned as `tx.toJSON()`; **gas + sender set by the wallet**, not the server | Non-custodial (G3): server must not touch gas payment/sender selection. `tx.build()` bytes would force server-side gas resolution. Wallet (zkLogin/dapp-kit) fills gas+sender then signs |
| D10 | Prefer official `@mysten/walrus` SDK over hand-rolled aggregator HTTP | SDK handles store/read + epoch management more robustly than raw publisher HTTP. Raw HTTP gateway = fallback only. Confirm shape via `sui-walrus` skill |

## 3. Component Boundaries

```
offchain/
  src/
    walrus/client.ts        # store(bytes)->blobId / fetch(blobId)->bytes + LRU cache
    hash/canonical.ts       # sha256(bytes)->32B; blobId encode/decode helpers
    pipeline/backtest.ts    # orchestrate: read on-chain artifact -> call py service -> build unsigned PTB
    sign/signer.ts          # interface Signer; TestSigner(deployer key) | UnsignedReturn
    api/server.ts           # Fastify: POST /backtest/run -> {jobId|unsignedPtb}; GET /backtest/:id
    commit_backtest.ts      # (existing) pure PTB builder — UNCHANGED
py-backtester/
    app.py                  # FastAPI: POST /run (sync)
    runner.py               # vectorbt Portfolio.from_signals; deterministic seed
    schema.py               # pydantic request/response contract
```

Dependency direction: `api → pipeline → {walrus, hash, sign, commit_backtest}`;
`pipeline → (HTTP) → py-backtester`. The Python service knows only Walrus I/O + vectorbt;
it has no Sui/PTB knowledge.

Each unit's purpose:
- **walrus/client** — the only thing that talks to the Walrus aggregator/publisher HTTP gateway. LRU cache so tamper-verify doesn't depend on aggregator latency (spec §6 demo cache).
- **hash/canonical** — single source of truth for `sha256` + 32-byte blob-id encoding, shared by client guards and verification.
- **pipeline/backtest** — the orchestration; the only place that sequences read→run→build.
- **sign/signer** — isolates the custody decision behind one interface.
- **api/server** — HTTP surface; thin, delegates to pipeline.
- **py-backtester** — independently deployable compute service.

## 4. Data Flow (one backtest)

```
1. client → POST /backtest/run {datasetId, strategyId, params, seed}
2. Node: gRPC getObject(datasetId)  → walrus_blob_id + content_hash   (NOT JSON-RPC, D8)
         gRPC getObject(strategyId) → walrus_blob_id + content_hash
3. Node → POST py-service/run {dataset_blob_id, dataset_content_hash,
                               strategy_blob_id, strategy_content_hash, params, seed}
4. Py: fetch both blobs ← Walrus; assert sha256(blob)==content_hash   ← TAMPER GATE
5. Py: vectorbt run → equity curve + trade log JSON (canonical serialization)
6. Py: store result blob → Walrus → compute result content_hash
7. Py → {result_blob_id, result_content_hash, metadata, stats}
8. Node: buildCommitBacktest({datasetId, strategyId, walrusBlobId, contentHash,
                              metadata, encrypted:false, sealId:[]}) → unsigned PTB
9a. production: return {unsignedPtb}  → frontend wallet signs (zkLogin/dapp-kit)
9b. dev/demo:   TestSigner signs+submits → {digest, resultArtifactId}
```

**Step 4 is the product's core guarantee** — the tamper-evident claim is enforced here.
A dataset/strategy blob mutated out from under the on-chain hash aborts the run; no PTB is built.

## 5. Interface Contracts

### Python service (pydantic / JSON)
```
POST /run
req:  { dataset_blob_id: hex32, dataset_content_hash: hex32,
        strategy_blob_id: hex32, strategy_content_hash: hex32,
        params: dict, seed: int }
resp: { result_blob_id: hex32, result_content_hash: hex32,
        metadata: str(<=512B JSON), stats: {sharpe, total_return, max_dd, n_trades} }
err:  422 hash mismatch (tamper gate) · 400 bad strategy · 500 run failure   (fail loud)
```

### Signer (Node)
```ts
interface Signer {
  // production default: returns serialized PTB (tx.toJSON()); gas + sender filled by the wallet (D9)
  buildOnly(tx: Transaction): Promise<{ unsignedPtb: string }>;
}
interface SubmitSigner extends Signer {
  // dev/demo: sign + submit with deployer key
  signAndSubmit(tx: Transaction): Promise<{ digest: string; created: ObjectRef[] }>;
}
```

### Node REST
```
POST /backtest/run
  body: { datasetId, strategyId, params, seed }
  prod  → 200 { unsignedPtb }
  dev   → 200 { digest, resultArtifactId }
  → 422 hash mismatch · 503 py-service/Walrus down · 400 bad input
GET  /backtest/:id      # reserved for async job status (D4); MVP may 501
```

## 6. Determinism Contract (PRD: bit-identical re-run)

- `seed` passed by Node, written into `metadata`; py seeds numpy + vectorbt RNG sources.
- **Canonical result serialization** (single py function): `json.dumps(sort_keys=True)`,
  fixed float formatting, no wall-clock timestamps in the hashed payload.
- Test: run the same fixture twice → assert identical `result_content_hash`.
- This is the highest-risk spot for nondeterminism; it gets its own unit test.

## 7. Error Handling / Fail-loud

- Walrus timeout → LRU cache fallback (demo pre-stages blobs); cache miss + timeout → explicit error, never swallowed.
- Hash mismatch → 422, pipeline aborts, **no** PTB built.
- Py service down → Node 503, surfaced.
- Existing Node fail-fast guards (32B hash / 512B metadata / dataset≠strategy) retained.

## 8. Testing Strategy

- **Walrus client**: mock HTTP — store→fetch round-trip, cache hit/miss, timeout.
- **Py runner**: fixed dataset fixture, run twice → assert equal hash (determinism); hash mismatch → 422.
- **Pipeline**: mock py-service + mock Walrus, assert unsigned-PTB structure (reuse existing PTB snapshot approach in `commit_backtest.test.ts`).
- **e2e (dev signer)**: real testnet, existing fixtures (DATASET kind0 / STRATEGY kind1) → real commit → verify created objects.
- **Monkey** (test.md requirement): malformed strategy src, oversized result, seed boundaries, tampered dataset blob, py service mid-run disconnect.

## 9. Config / Environment

- Walrus access: prefer official `@mysten/walrus` SDK (D10); aggregator/publisher HTTP URLs in
  `offchain/.env` as fallback. **Confirm current SDK shape + testnet endpoints via `sui-walrus`
  skill at implementation time** (endpoints/SDK change; do not hardcode from memory).
- gRPC endpoint (testnet) → `offchain/.env`; JSON-RPC NOT used (D8).
- Reuse existing generic `.env` names: `PACKAGE_ID`, `MEMBER_CAP`, `DATASET_ID`, `STRATEGY_ID`, `DEPLOYER_SK` (runtime-only, never persisted).

## 10. Open Items (deferred, not blocking)

- Async job queue (Redis/arq) when long-running sweeps / multi-tenant load arrives (D4).
- Seal encryption of result blobs (D7).
- Researcher agent (LLM strategy proposal) — separate plan.
- gRPC indexer to materialize the DAG — separate plan.
```
