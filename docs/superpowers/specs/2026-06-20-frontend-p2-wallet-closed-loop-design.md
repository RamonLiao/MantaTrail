# Frontend P2 — Wallet-Path Closed Loop (Design)

> Track: Walrus (Sui Overflow 2026). Branch `feat/offchain-stack`. Date 2026-06-20.
> Builds on `2026-06-20-frontend-design.md` §8 (which made most architecture decisions) and the executed P1 (read-only DAG on live indexer).
> **Scope owner note:** this is the §8.5 priority-2 item ("wallet-path closed loop"). zkLogin/Enoki/gas-sponsorship is explicitly **P3** and out of scope here.

## 1. Goal

Close the loop end-to-end **with a browser wallet**: from the backtest form → backend builds an unsigned PTB → user independently validates and signs in their wallet → tx finalizes on testnet → the new result artifact gets indexed → the DAG focuses the new node. No blind-signing. No Move changes.

**Success criteria (verifiable):**
1. Running a backtest against the demo seed fixtures produces an unsigned PTB, and the wallet signs+submits a tx that mints+freezes a result Artifact + 2 lineage edges (same shape as the 2026-06-15 e2e).
2. A tampered/foreign PTB (Move target not in allowlist, or a coin-draining command) is **rejected before signing** with a visible reason — never reaches the wallet.
3. After finality, the new artifact ID appears as a focused DAG node via targeted indexer poll, viewport preserved.
4. Double-click on Run/Sign does not produce two txs (idempotency).
5. Reload mid-flight resumes polling for a persisted pending digest.

### 1.1 Gating spike (FIRST P2 task — sui-architect review F1)

dapp-kit 1.1.1's `useSignAndExecuteTransaction` submits via `client.executeTransactionBlock` = **JSON-RPC Quorum Driver**. Protocol 124 marks JSON-RPC removal April 2026 / Quorum Driver disabled — **today (2026-06-20) is past that date**. The whole wallet-submit loop may not function on testnet. **(Speculative until measured.)**

**Task 1 of P2 is a spike:** sign+submit one real testnet tx via the installed dapp-kit 1.1.1 path. If it succeeds, proceed. If execute is dead, take a fallback before building the rest:
- (a) migrate the signing/exec path to `@mysten/dapp-kit-react` (gRPC, the official current path), or
- (b) wallet `signTransaction` (sign only) + self-submit via gRPC `client.core.executeTransaction` (the off-chain stack already uses this `client.core` path — confirmed working 2026-06-15).

No downstream P2 work proceeds until the exec transport is proven.

## 2. Scope decisions (locked with user, 2026-06-20)

| Topic | Decision | Rationale |
|---|---|---|
| PTB response shape | **Extend current `tx.toJSON()`** response, do NOT switch to base64 tx bytes | Non-custodial backend has no sender/gas coin → cannot build complete BCS bytes. `toJSON()` leaves them blank for the wallet to fill, and is client-parseable for validation. Corrects §8.1#4's literal `txBytesBase64`. |
| Signer | **WalletSigner only** (dapp-kit). `SignerAdapter` interface leaves an `EnokiZkLoginSigner` extension point. | §8.5 sequences zkLogin as P3; wallet path proves the security boundary + lifecycle without Enoki account/API-key dependency. |
| Auth/gas for zkLogin | **Deferred to P3 — Enoki** (managed salt/prover + sponsored gas). Not in P2. | New-Google-user gas problem is real but belongs to the zkLogin path. Wallet users already hold SUI. |
| Backtest input | **Demo-seed dropdown + free-form artifact-ID entry (both)** | Dropdown = robust demo; free-form = flexibility. Free-form is an attack surface → validated client+server (§5.4). |
| Backend `summary` trust | **Untrusted display hint** | Malicious/compromised backend could lie. The approved summary is **derived client-side** from the parsed tx and cross-checked. |

## 3. Component boundaries & data flow

```
BacktestForm ──run──> POST /backtest/run (py compute + build PTB)   [backend, TS only]
   │                      └─> { unsignedPtb:toJSON, stats, resultBlobId,
   │                            resultContentHash, network, expectedTargets, summary }
   ▼                                   │
BacktestResultCard(stats)              ▼
                          SignerAdapter.signAndExecute(unsignedPtb, validationCtx)
                              ① preSignValidate()  ← SECURITY BOUNDARY (pure fn)
                              ② WalletSigner: dapp-kit useSignAndExecuteTransaction
                                 (wallet fills gas+sender, signs, submits)
                                            │
                                            ▼  signAndExecute returns { digest, rawEffects(BCS) }
                                               (NOT a parsed created[] — F2)
                              targeted-poll indexer GET /artifacts/by-digest/:digest until 200 or timeout
                                            │   → indexer already indexed ArtifactCreated w/ that digest
                                            ▼
                              DAG: highlight new node + "Focus new artifact" (viewport kept)
```

- **No backend submit endpoint.** The wallet signs and submits; the frontend gets back `{ digest, rawEffects }`.
- **New artifact ID comes from the indexer, not from tx effects (F2).** dapp-kit returns `effects` as base64 BCS `rawEffects`, not a parsed `{created:[...]}`. Rather than BCS-decode client-side, poll the indexer **by tx digest** (it already indexes `ArtifactCreated` with the digest). This keeps the indexer as the single read source and dodges the deprecated JSON-RPC effects path. Requires a small new reader endpoint (§4).
- **No Move changes** → P2 uses the existing `commit_backtest` PTB shape. Generic reviewer is acceptable (no Move dual-review override needed). The pre-sign validator IS auth/money-path core logic → red-team it (§6).

## 4. Backend changes (offchain TS only)

`offchain/src/api/server.ts` `POST /backtest/run` response extended (additive, non-breaking):

```ts
interface RunResponse {
  unsignedPtb: string;          // existing: tx.toJSON()
  resultBlobId: string;         // existing
  resultContentHash: string;    // existing
  stats: BacktestStats;         // existing (from py-backtester)
  network: 'testnet';           // NEW: client asserts wallet network match
  expectedTargets: string[];    // NEW: Move call allowlist, e.g.
                                //   ["<PKG>::artifact::mint","<PKG>::lineage::add_edge",
                                //    "0x2::transfer::public_freeze_object"]
  summary: string;              // NEW: human hint ONLY (untrusted; client re-derives)
}
```

- `expectedTargets` is built from `PACKAGE_ID` server-side so the demo doesn't hardcode it in two places; the client treats it as a hint and ALSO enforces its own hardcoded allowlist (defense in depth — a compromised backend cannot widen the allowlist).
- §8.3 stats gap is already closed: `stats` is in the current response from py-backtester; `<BacktestResultCard>` renders it directly. No new stats source needed.

### 4.1 New indexer reader endpoint (F2)

`GET /artifacts/by-digest/:digest` on the reader (`offchain/src/indexer/reader/routes.ts`): returns the artifact(s) created in that tx digest, or 404 until indexed. The indexer already stores `ArtifactCreated` with its source tx digest — this adds a lookup by that column (Store method `getArtifactsByDigest(digest)`), no new ingestion. This is the targeted-poll target that gives the frontend the new artifact ID without parsing tx effects. Backend-only change, no Move.

## 5. Frontend design

### 5.1 SignerAdapter (`frontend/src/signing/`)

```ts
interface SignResult { digest: string; effects: TxEffects; }
interface ValidationCtx {
  expectedNetwork: 'testnet';
  allowlist: string[];          // hardcoded client-side, NOT from backend
  expectedInputs: { datasetId: string; strategyId: string; memberCapId: string };
  gasCeilingMist: bigint;
  backendSummary: string;
}
interface SignerAdapter {
  readonly kind: 'wallet' | 'zklogin';
  signAndExecute(unsignedPtb: string, ctx: ValidationCtx): Promise<SignResult>;
}
class WalletSigner implements SignerAdapter { /* dapp-kit useSignAndExecuteTransaction */ }
// EnokiZkLoginSigner — P3 extension point, not implemented here.
```

`signAndExecute` calls `preSignValidate` first and throws `PreSignRejection` (with violations) before touching the wallet.

### 5.2 preSignValidate (`frontend/src/signing/validate.ts`, pure fn)

`preSignValidate(unsignedPtb: string, ctx: ValidationCtx) → { ok: boolean; derivedSummary: string; violations: string[] }`

1. `Transaction.from(unsignedPtb)` → inspect `getData()` commands + inputs.
2. Every `MoveCall` target ∈ `ctx.allowlist`; any other module/function → violation.
3. No `SplitCoins`/`TransferObjects`/`MergeCoins` touching gas or sending coins to a non-self address → violation (this PTB only mints/edges/freezes; no coin movement expected).
4. gas budget (if present) ≤ `ctx.gasCeilingMist`.
5. object inputs match `ctx.expectedInputs` (dataset/strategy/memberCap).
6. `ctx.expectedNetwork` === wallet's current network → else violation. **Exact source (F3):** `useCurrentAccount().chains` (e.g. `['sui:testnet']`) cross-checked against the provider `defaultNetwork`. Pin this source so a chain mismatch can't silently pass.
7. Derive `derivedSummary` from parsed commands; if it disagrees with `ctx.backendSummary`, add a violation (surfaced as red text, blocks signing).

`ok === false` → render violations, disable the sign action.

### 5.3 Tx lifecycle state machine (`frontend/src/signing/txLifecycle.ts`)

States: `idle → building → awaiting-signature → submitted → finalized → indexed → focused`, plus `error`/`timeout` per stage.

- `idempotencyKey` (per Run click) guards against double-submit; the machine refuses a second `submit` while one is in flight. **Limitation (F4, fail-loud):** `commit_backtest` mints a fresh Artifact every call — there is NO on-chain dedup. This guard is therefore **purely client-side**; a reload-then-resubmit race can still double-mint. Acceptable for the demo, but stated explicitly — do not claim on-chain idempotency.
- On reaching `submitted`, persist `{ digest, idempotencyKey, expectedArtifactPoll }` to `localStorage`. On reload, if a persisted pending op exists, resume at the poll stage (P2 minimal recovery: continue polling; no rich resume UI).
- UI shows three distinct stages — "awaiting signature" / "on-chain confirming" / "waiting for indexer" — never one undifferentiated spinner.
- Each stage has a timeout with a retry affordance; a stage timeout surfaces loudly (Rule 12), does not silently hang.

### 5.4 BacktestForm (`frontend/src/backtest/`)

- Dataset + strategy selectors: a **dropdown of demo seed fixtures** (known testnet `DATASET 0xf78316…a193`, `STRATEGY 0x7611…956b`) **plus a free-form artifact-ID field**.
- Free-form path: before enabling Run, fetch indexer `GET /artifacts/:id` and assert **exists + kind ∈ {dataset, strategy} + belongs to the active workspace**; otherwise block with a reason. The backend also re-validates kind (frontend validation is untrusted — defense in depth).
- Params: `fast`/`slow` ints (the dual-MA strategy). Seed optional.

### 5.5 finalized → indexed → focus

- After `signAndExecute` resolves with the tx `digest`, **do not parse `rawEffects` client-side (F2).** Targeted-poll the new reader endpoint `GET /artifacts/by-digest/:digest` until 200 or timeout — the indexer returns the artifact(s) it indexed for that digest, giving the result Artifact ID. (do not refetch the whole graph repeatedly.)
- On indexed: invalidate the workspace graph query, then **keep viewport**, highlight the new node, show a "Focus new artifact" button. No auto fit-view (it hides the change — §8.1#7).

## 6. Red-team (P2 core = auth/money path; vectors enumerated per dev-rules)

| Vector | Defense |
|---|---|
| Malicious/compromised backend swaps PTB to drain the wallet | Client-side hardcoded Move-target allowlist + no-coin-movement check (§5.2 #2,#3). Backend cannot widen the allowlist. |
| Backend `summary` lies about what the tx does | Client re-derives summary from parsed tx; mismatch blocks signing (§5.2 #7). |
| Double-click Run/Sign → two txs / double mint | `idempotencyKey` + state machine single-flight guard (§5.3). |
| Free-form artifact ID = arbitrary/foreign object fed to backend | Client validates exists+kind+workspace before Run; backend re-validates kind (§5.4). |
| Wallet on wrong network signs a testnet tx (or vice versa) | network equality check before signing (§5.2 #6). |

## 7. Testing (TDD; intent-encoding per Rule 9 + monkey per test.md)

- **preSignValidate** (pure, the security core): accept the real `commit_backtest` PTB; reject — foreign Move target, an injected coin-transfer command, gas over ceiling, mismatched object inputs, wrong network, backend-summary mismatch. These encode WHY (each maps to a red-team vector), and must fail if the allowlist logic regresses.
- **txLifecycle**: state transitions; double-submit blocked by idempotency; persisted-digest reload resumes at poll; stage timeout surfaces error not hang.
- **BacktestForm free-form validation**: missing ID / wrong-kind / wrong-workspace blocked; valid seed passes.
- **finalized→indexed**: poll `GET /artifacts/by-digest/:digest` resolves the new artifact ID once indexed; poll stops on 200; timeout path surfaces (no silent hang).
- **Backend**: `/backtest/run` response includes `network`/`expectedTargets`/`summary`; `expectedTargets` derived from `PACKAGE_ID`. New reader route `GET /artifacts/by-digest/:digest` returns indexed artifact(s) for a digest, 404 until indexed; `getArtifactsByDigest` Store method covered on MemStore + live PG (gated).
- **Monkey**: malformed `unsignedPtb` string → validator fails loud (not a crash); PTB with 0 commands; PTB with duplicate MoveCalls; reload with a corrupt persisted pending op.

## 8. Out of scope (later phases)

- zkLogin / Enoki login + sponsored gas + sponsor-side allowlist & rate-limit → **P3**.
- Verifier's Eye (Walrus fetch + Web Worker hash + 3-state strip) → **P3**.
- Marketplace/Settings write actions (subscribe/list/members) → no backend endpoints → stay coming-soon.
- Rich reload-recovery UI (P2 does minimal poll-resume only).

## 9. Known anchors (from prior e2e gates)

- Demo seed: `DATASET 0xf78316d264225dd85541fe44e31d00faf905bd79090dd1c936eb31c8d33fa193` (kind 0), `STRATEGY 0x7611151bf7c5bf874505442c6720d3690c6fc66b7829416e257ed71e2398956b` (kind 1). Result of that run: `0xcd5c…5b9e`.
- DAG lives in workspace `0xd4cf36…` (RootRedirect currently lands on `r4-test-ws` with 0 nodes — P2/P3 may add a workspace switcher; not in P2 scope unless trivial).
- Indexer reader routes confirmed: `GET /artifacts/:id` (404 when missing), `GET /workspaces/:id/graph`. P2 adds `GET /artifacts/by-digest/:digest`.
- Installed SDKs (verified 2026-06-20): `@mysten/dapp-kit` **1.1.1** (JSON-RPC, `dapp-kit-react` NOT installed), `@mysten/sui` **2.19.0**. `artifacts` table already has `tx_digest TEXT NOT NULL` (schema.sql:32) — by-digest lookup is `WHERE tx_digest=$1` (consider adding `artifacts_digest` index; demo-scale optional).

## 10. sui-architect review applied (2026-06-20)

Folded findings F1–F4 from the Protocol-124 architecture review:
- **F1 (Critical)** → §1.1 gating spike + gRPC fallbacks. JSON-RPC exec path may be dead post-April-2026.
- **F2 (High)** → §3/§4.1/§5.5 switched new-artifact-ID discovery from `effects.created` (not returned parsed) to indexer `by-digest` poll.
- **F3 (Medium)** → §5.2#6 pinned network source (`useCurrentAccount().chains`).
- **F4 (Note)** → §5.3 on-chain non-idempotency stated explicitly.
- Confirmed correct: `Transaction.from` v2 usage, non-custodial toJSON + client-side independent validation (never blind-sign).
