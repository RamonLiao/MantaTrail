# QuantLab — System Architecture Specification

> **Version**: 0.2 (full architecture + roadmap)
> **Date**: 2026-05-30
> **Supersedes**: `docs/specs/2026-05-28-quantlab-system-spec.md` (v0.1, MVP-only)
> **Source business spec**: `BUSINESS_SPEC.md` (Walrus track)
> **Protocol target**: Sui v1.72.2 / Protocol 124 (testnet); mainnet v1.71.1 / Protocol 123 (May 2026)
> **Scope**: Full system (MVP → v1 → v2). MVP slice is explicitly bounded in §3; v1/v2 are architected at interface level, not implementation depth.

---

## 0. Changes vs v0.1 (read first)

Three material changes from the 2026-05-28 spec, all driven by re-run architect decisions:

| # | v0.1 | v0.2 | Why |
|---|---|---|---|
| C1 | Artifacts as **dynamic object fields** under shared `Workspace` | Artifacts created **owned then `public_freeze_object`**; write-auth via **`MemberCap`** | Eliminates shared-object write contention on every mint (v0.1's "saves consensus" claim was inverted — mutating a shared object serializes writers). Frozen objects are globally readable by immutable ref → clean look-ahead check + clean LP verifier. |
| C2 | Seal **deferred to v1** | **Seal + signal marketplace in MVP** (new module `signal_market`) | Architect decision. **⚠ Conflict flagged**: `BUSINESS_SPEC §14 Q5` and `IDEA_REPORT` lean *defer Seal*. See §3.3 risk note — Seal is in-scope but on a **cut-able parallel track**, not on the demo critical path. |
| C3 | zkLogin deferred | zkLogin Google onboarding in MVP (matches `BUSINESS_SPEC §8` step 1), dapp-kit wallet as fallback | Spec user-flow assumes zkLogin; kept but fallback-protected. |

If C2 endangers the 4-week window, the documented fallback is: ship verifiable-lineage loop (C1) as the demo, demo Seal on a single pre-staged listing, defer payment-split to v1.

---

## 1. Executive Summary

QuantLab anchors quant-research artifacts (datasets, strategies, model weights, backtest results, reviews) into a **content-addressed lineage DAG** on Sui, with the bytes held in **Walrus**. Every node a user sees is independently verifiable: `sha256(walrus_blob) == artifact.content_hash` on-chain. Proprietary strategy/signal bytes can be **Seal-encrypted** and sold via an on-chain subscription policy, while the *lineage proof stays public* — buyers verify what they buy before paying.

**One-paragraph architecture**: A React + dApp-kit frontend (zkLogin onboarding) drives a Node/TS orchestrator hosting four agents (Researcher, Backtester, Reviewer, Compliance — two in MVP). The Backtester wraps **vectorbt** in a Python worker. Each artifact is erasure-coded to Walrus via the aggregator HTTP API; the orchestrator returns an unsigned PTB that the user's wallet signs to mint a **frozen `Artifact`** and zero-or-more **`LineageEdge`** objects linking parents. Write access is gated by an owned **`MemberCap`** so mints never touch shared state and run in parallel. A custom **gRPC-event indexer** materializes the DAG for the frontend. Seal-gated strategy IP is enforced by a `signal_market` Move module whose `seal_approve` function the Seal key servers dry-run.

---

## 2. Architectural Goals & Non-Goals

**Goals**
- **G1 — Verifiability**: any third party can re-fetch a blob and re-hash to match on-chain `content_hash`.
- **G2 — Strict-DAG temporal integrity**: a child artifact's `created_at_ms` is strictly greater than every parent's, enforced in Move against `sui::clock::Clock` (anti look-ahead-bias).
- **G3 — Non-custodial**: user signs all PTBs; QuantLab never holds keys or assets.
- **G4 — Tamper-evidence on immutable bytes**: artifacts are frozen → impossible to mutate post-mint.
- **G5 — IP-preserving sale**: Seal-encrypted bytes sellable without revealing source; lineage public.
- **G6 — Demo-grade latency**: tamper-verify renders pass/fail in <5s.

**Non-Goals (MVP)** — multi-asset library (one pair: SUI/USDC), walk-forward/Monte-Carlo, live/paper trading bridges (v2), Compliance PDF export (v1), MemWal cross-session memory (v1), governance-set fee splits (fixed 5% MVP).

---

## 3. Scope Phasing

### 3.1 MVP (4-week hackathon, testnet)
- Modules: `workspace`, `artifact`, `lineage`, `signal_market` (Seal).
- One asset pair SUI/USDC 1-min candles (~10 MB Parquet blob).
- One parameterized mean-reversion strategy template.
- Agents: **Researcher** (LLM, proposes params) + **Backtester** (deterministic Python/vectorbt).
- Frontend: lineage DAG (React-Flow), strategy form, one-click tamper-verify, one Seal-gated listing demo.
- Onboarding: zkLogin Google (dapp-kit wallet fallback).

### 3.2 v1 (3 months)
- **Reviewer** agent (LLM critique loop) + **Compliance** agent (audit-trail export).
- Multi-asset (BTC, ETH, top-10 perps).
- Full signal marketplace with revenue-share + governance hooks.
- **MemWal** persistent agent memory.

### 3.3 v2 (6–12 months)
- Walk-forward optimization, Monte-Carlo, regime detection.
- Live paper-trading read-only bridge (Hyperliquid / **DeepBook** via PTB).
- LP dashboard + third-party agent SDK plugging into the lineage graph.

> **⚠ Risk note (C2)**: Seal+marketplace in MVP is the largest schedule risk. Critical-path demo = G1+G2 (verifiable lineage). Seal listing is a **parallel track**; if week-3 burndown slips, cut `subscribe`/payment split, keep a single pre-encrypted `seal_approve` demo.

---

## 4. System Overview

```
┌─────────────────────────────────────────────────────────────────────────┐
│                     Frontend (React + dApp-kit + zkLogin)                 │
│   Lineage DAG (React-Flow) · Strategy form · Verify button · Listing UI   │
└────────┬──────────────────────────────────────────────┬───────────────────┘
         │ wallet/zkLogin sign (PTB)                      │ DAG queries (ws/REST)
         ▼                                                ▼
┌──────────────────────────┐                  ┌─────────────────────────────┐
│  Orchestrator (Node/TS)  │                  │  Indexer (Node/TS, gRPC)    │
│  Agent runner · PTB build │                  │  Subscribes Move events     │
│  Walrus client · Seal enc │                  │  Materializes DAG view      │
└───┬──────────┬───────────┘                  └──────────────┬──────────────┘
    │          │                                             │
    │          ▼                                             │
    │   ┌────────────────────────┐                           │
    │   │ Backtester worker (Py) │                           │
    │   │  vectorbt · det. seed  │                           │
    │   └───────┬────────────────┘                           │
    │           │                                            │
    ▼           ▼                                            ▼
┌──────────────────────────┐                  ┌─────────────────────────────┐
│   Walrus (blobs)         │      hash         │   Sui (Move objects+events) │
│  dataset/strategy/result │◄────match────────►│  Workspace(shared) ·        │
│  trade log · (Seal CT)   │                  │  MemberCap/OwnerCap(owned)  │
└──────────────────────────┘                  │  Artifact/LineageEdge(frozen)│
                                               │  SignalListing/Subscription │
                       ┌───────────────┐       └──────────────┬──────────────┘
                       │ Seal key      │ dry-run seal_approve  │
                       │ servers (t-of-n)│◄────────────────────┘
                       └───────────────┘
```

---

## 5. Move Module Design

Package `quantlab`. 4 modules. Upgradeable via `UpgradeCap` retained by deployer (hardware wallet post-hackathon). Dependency order (leaf → root): `workspace` → `artifact` → `lineage`; `signal_market` depends on `artifact`.

### 5.1 `quantlab::workspace`

```move
public struct Workspace has key {
    id: UID,
    owner: address,
    name: String,
    member_count: u64,
    created_at_ms: u64,
}

/// Admin capability. Non-transferable: no `store` → cannot use public_transfer.
public struct OwnerCap has key {
    id: UID,
    workspace_id: ID,
}

/// Write capability. Owned, granted by OwnerCap holder. No `store`.
public struct MemberCap has key {
    id: UID,
    workspace_id: ID,
    member: address,
}
```

- `Workspace` is **shared** (governance root + indexer anchor) but **mutated only on membership changes** — never on artifact/edge mint. This is the key concurrency property.
- `OwnerCap` / `MemberCap` have **`key` only (no `store`)** → cannot be moved by `public_transfer`, preventing capability laundering. Admin transfer is a Move-level fn emitting an event.
- `grant_member(&OwnerCap, addr, ctx)` mints a `MemberCap` to `addr`, increments `member_count`, emits `MemberChanged`.

### 5.2 `quantlab::artifact`

```move
const KIND_DATASET: u8 = 0;
const KIND_STRATEGY: u8 = 1;
const KIND_RESULT: u8 = 2;
const KIND_REVIEW: u8 = 3;
const KIND_MODEL: u8 = 4;

public struct Artifact has key, store {
    id: UID,
    workspace_id: ID,
    walrus_blob_id: vector<u8>,   // 32-byte Walrus blob id
    content_hash: vector<u8>,     // 32-byte sha256 of canonical blob bytes
    kind: u8,
    creator: address,
    created_at_ms: u64,           // from Clock, NOT user input
    encrypted: bool,              // true if blob is Seal ciphertext
    seal_id: vector<u8>,          // Seal identity (empty if !encrypted)
    metadata: String,             // ≤512B JSON: name, schema hint, agent run id, seed
}
```

- Mint flow (in one PTB): `mint(&MemberCap, blob_id, hash, kind, meta, seal_id, &Clock, ctx) → Artifact`, then **`transfer::public_freeze_object(artifact)`**. After freezing it is immutable and globally readable.
- `mint` asserts `cap.workspace_id == workspace_id`, `len(hash)==32`, `len(blob_id)==32`, `len(metadata)<=512`. **No `&Workspace` argument → no shared contention.**
- Emits `ArtifactCreated`.

### 5.3 `quantlab::lineage`

```move
const TF_INGESTION: u8 = 0;
const TF_BACKTEST: u8 = 1;
const TF_REVIEW: u8 = 2;
const TF_ITERATION: u8 = 3;

public struct LineageEdge has key, store {
    id: UID,
    workspace_id: ID,
    from_artifact: ID,
    to_artifact: ID,
    transform_kind: u8,
    created_at_ms: u64,
}
```

- `add_edge(&MemberCap, from: &Artifact, to: &Artifact, tf: u8, &Clock, ctx)` then freeze.
- **Both artifacts passed by immutable reference** — legal because they are frozen. Constructor enforces:
  - `from.workspace_id == to.workspace_id == cap.workspace_id` → `E_WORKSPACE_MISMATCH`
  - `from.created_at_ms < to.created_at_ms` → `E_TEMPORAL_ORDER` (look-ahead guard, G2)
- Many-to-one lineage (result has dataset+strategy parents) = two `add_edge` calls in the same PTB.
- Emits `LineageEdgeCreated`. Edge dedup is an **indexer** concern (frozen objects can't be keyed/queried on-chain), documented as acceptable (re-attestation allowed).

### 5.4 `quantlab::signal_market` (Seal)

```move
public struct SignalListing has key {
    id: UID,
    workspace_id: ID,
    artifact_id: ID,            // the encrypted strategy/signal Artifact
    seller: address,
    price: u64,                 // MIST per period
    period_ms: u64,
    platform_bps: u16,          // 500 = 5% (fixed MVP, governance v1)
    seal_id_prefix: vector<u8>, // namespace for this listing's Seal identities
}

public struct Subscription has key {
    id: UID,
    listing_id: ID,
    subscriber: address,
    expiry_ms: u64,
}
```

- `list(&MemberCap, artifact: &Artifact, price, period_ms, prefix, ctx)`: asserts `artifact.encrypted == true`, `artifact.workspace_id == cap.workspace_id`. Creates a **shared** `SignalListing`.
- `subscribe(listing: &SignalListing, pay: Coin<SUI>, &Clock, ctx)`: asserts `coin::value(&pay) >= listing.price`; splits `platform_bps` to platform treasury, remainder to `listing.seller`; mints `Subscription{ expiry = now + period_ms }` to sender. Emits `Subscribed`.
- **Seal access control** (key servers dry-run this; aborting = deny):

```move
// ✅ VERIFIED 2026-05-30 vs @mysten/seal ^1.1: signature uses `public fun` (NOT
// `entry`); key servers dry-run a PTB calling it with onlyTransactionKind:true.
// Implemented in signal_market.move as public fun. Real key-server dry-run still TODO.
public fun seal_approve(
    id: vector<u8>,
    sub: &Subscription,
    listing: &SignalListing,
    clock: &Clock,
) {
    assert!(sub.listing_id == object::id(listing), E_NO_ACCESS);
    assert!(is_prefix(listing.seal_id_prefix, id), E_NO_ACCESS);
    assert!(clock.timestamp_ms() <= sub.expiry_ms, E_EXPIRED);
}
```

### 5.5 Events

```move
public struct ArtifactCreated has copy, drop {
    workspace_id: ID, artifact_id: ID, kind: u8,
    walrus_blob_id: vector<u8>, content_hash: vector<u8>,
    creator: address, created_at_ms: u64, encrypted: bool,
}
public struct LineageEdgeCreated has copy, drop {
    workspace_id: ID, edge_id: ID, from_artifact: ID, to_artifact: ID,
    transform_kind: u8, created_at_ms: u64,
}
public struct MemberChanged has copy, drop { workspace_id: ID, member: address, added: bool }
public struct Subscribed has copy, drop {
    listing_id: ID, subscriber: address, expiry_ms: u64, paid: u64,
}
```

### 5.6 Error codes

```move
const E_NOT_MEMBER: u64       = 1;   // cap.workspace_id mismatch
const E_HASH_LENGTH: u64      = 2;   // != 32
const E_BLOB_ID_LENGTH: u64   = 3;   // != 32
const E_TEMPORAL_ORDER: u64   = 4;   // child <= parent
const E_WORKSPACE_MISMATCH: u64 = 5; // edge/listing crosses workspaces
const E_METADATA_TOO_LONG: u64 = 6;  // > 512 bytes
const E_NOT_ENCRYPTED: u64    = 7;   // listing a non-encrypted artifact
const E_INSUFFICIENT_PAYMENT: u64 = 8;
const E_NO_ACCESS: u64        = 9;   // seal_approve
const E_EXPIRED: u64          = 10;  // subscription expired
```

### 5.7 Permission model

| Action | Auth |
|---|---|
| Mint artifact / add edge | owned `MemberCap` for that workspace |
| Grant/revoke member | `OwnerCap` |
| List signal / set price | `MemberCap` + artifact ownership-by-workspace |
| Subscribe / decrypt | pay → `Subscription` → `seal_approve` time check |
| Read lineage | public (frozen objects + events) |

---

## 6. Storage Strategy (Walrus)

| Artifact kind | Size | Storage | Notes |
|---|---|---|---|
| Dataset (SUI/USDC 1-min, ~30d) | ~10 MB | Walrus (erasure-coded) | Parquet, row-groups sorted by ts for canonical hashing |
| Strategy source (.py) | ~5 KB | Walrus | uniform verification path; Seal-encrypted if listed |
| Equity curve (JSON per-bar) | ~500 KB | Walrus | |
| Trade log (JSON) | 50–200 KB | Walrus | |
| Model weights (v1) | MB–GB | Walrus | erasure-coded, RedStuff ~5× expansion |
| Artifact metadata | <512 B | **inline on Sui** | avoids extra round-trip for DAG view |

- **Client path**: orchestrator/frontend → Walrus aggregator HTTP gateway (PUT store / GET fetch). MVP uses minimum testnet epoch retention.
- **Hashing**: SHA-256 over exact uploaded bytes; datasets canonicalized (sorted Parquet row-groups) so identical source → identical hash.
- **Demo cache**: orchestrator keeps a `blob_id → bytes` LRU so tamper-verify doesn't depend on aggregator latency; pre-stage demo blobs before pitch.
- **Seal**: encryption client-side (orchestrator), ciphertext stored on Walrus, `seal_id` recorded in the `Artifact`. Plaintext never leaves the seller.

---

## 7. Off-chain Components

### 7.1 Orchestrator (Node 20 / TS, `@mysten/sui` — `Transaction`, gRPC client)
Hosts agents; builds **unsigned** PTBs (mint+freeze+edges in one block); wraps Walrus client + Seal SDK. REST: `POST /ingest`, `POST /strategy/propose`, `POST /backtest/run`, `POST /listing`, `GET /workspace/:id/dag`. No DB — indexer holds materialized state.

### 7.2 Backtester worker (Python + vectorbt)
Subprocess via in-process **BullMQ** (Redis only if time permits week 3). Loads dataset Parquet from Walrus, runs `Portfolio.from_signals(...)`, writes equity curve + trade log, returns blob_ids + hashes. **Deterministic seed** stored in `metadata` → bit-identical re-runs. *vectorbt over backtrader*: vectorized (~100–1000× faster on sweeps), maintained, and a single clean call surface for LLM tool-use.

### 7.3 Indexer (Node/TS, gRPC)
Subscribes `ArtifactCreated` / `LineageEdgeCreated` / `Subscribed` via Sui **gRPC** (GA). In-process adjacency list per `workspace_id`; serves DAG JSON + websocket push to frontend; dedups edges for UI. Reconnect → replay from last checkpoint. (JSON-RPC is **removed** as of April 2026 — gRPC primary, GraphQL beta for ad-hoc only.)

### 7.4 Agents

| Agent | Phase | Model | Tools |
|---|---|---|---|
| Researcher | MVP | Haiku 4.5 (cost cap) | `propose_strategy(asset, template, params) → .py` |
| Backtester | MVP | none (deterministic) | invoked by orchestrator |
| Reviewer | v1 | Sonnet 4.6 | reads result blob → emits critique artifact |
| Compliance | v1 | Sonnet 4.6 | walks lineage DAG → audit export |

Iteration cap: 3 Researcher loops/session. Cross-session memory (MemWal) = v1.

---

## 8. End-to-End Data Flow

See `docs/architecture/data-flow.mmd`. Summary (UC-1):
ingest dataset → mint+freeze `Artifact:Dataset` → author strategy (Researcher) → mint+freeze `Artifact:Strategy` → run backtest (vectorbt) → mint+freeze `Artifact:Result` + 2 `LineageEdge` (dataset→result, strategy→result) in one PTB → indexer pushes DAG update.
**Tamper finale**: click node → frontend GETs Walrus blob → re-SHA-256 → compare to indexer's `content_hash` → ✅/❌.
**Seal flow (UC-2)**: seller encrypts strategy → ciphertext to Walrus → mint encrypted `Artifact` → `list()` → buyer `subscribe()` pays SUI → `Subscription` minted → Seal key servers `seal_approve` → buyer decrypts; lineage stayed public throughout.

---

## 9. Security Considerations

| Threat | Vector | Mitigation |
|---|---|---|
| Hash forgery | mint hash of blob B while uploading blob A | hash computed in orchestrator from same buffer; LP independently re-fetches+re-hashes (the whole point) |
| Look-ahead bias | backdate parent dataset | edge constructor asserts `from.created_at_ms < to.created_at_ms` against `Clock`; ts not user-supplied |
| Capability laundering | airdrop/phish `OwnerCap`/`MemberCap` | caps are `key`-only (no `store`) → no `public_transfer` |
| Artifact mutation | tamper after mint | `public_freeze_object` → immutable |
| Seal bypass | decrypt without paying | `seal_approve` checks `Subscription.listing_id` + prefix + non-expiry; threshold key servers |
| Payment skim | underpay subscription | `assert!(coin::value >= price)`; split computed in Move |
| Walrus outage | demo bricks | LRU cache + pre-staged blobs |
| LLM cost runaway | infinite Researcher loop | hard cap 3 iters; Haiku not Opus |
| Reentrancy / overflow | — | Move linear types (N/A); `u64` counters, no user-arithmetic overflow path |

**Red-team (≤5, per project rule)** — full version in `docs/security/threat-model.md`:
1. Cross-workspace edge insertion → `E_WORKSPACE_MISMATCH`.
2. Subscription replay across listings → `sub.listing_id == object::id(listing)`.
3. Expired-sub decrypt → `clock.timestamp_ms() <= expiry_ms`.
4. Member attests another's blob → *by design* (content is what's verified); documented.
5. OwnerCap holder locks workspace → MVP single-owner; v1 multisig owner.

---

## 10. Testing Strategy

- **Move unit**: every `assert!` path; `test_scenario` + `clock::create_for_testing`.
- **Move integration**: full ingest→strategy→backtest→2 edges; list→subscribe→`seal_approve` happy + expired path.
- **Orchestrator**: mock Walrus, hash determinism, PTB snapshot, Seal encrypt/decrypt round-trip.
- **E2E**: testnet package + scripted run asserts indexer DAG shape.
- **Monkey/fuzz** (project rule): random byte payloads to mint, timestamp permutations to edge, underpayment/overpayment to subscribe, malformed `seal_id` — expect correct error codes.
- Gas tracking via `sui-dev-agents:gas` at week-3 feature freeze.

---

## 11. Deployment Plan

- **W1**: `workspace`+`artifact`+`lineage` + unit tests on **devnet**.
- **W2**: orchestrator + Walrus + frontend skeleton; deploy to **testnet**; zkLogin onboarding.
- **W3**: agents, indexer, DAG UI, tamper-verify; `signal_market` + Seal on parallel track; feature freeze.
- **W4**: demo polish, dry runs, offline fallback (cached blobs). No mainnet in MVP.

```
move/quantlab/
  Move.toml
  sources/{workspace,artifact,lineage,signal_market}.move
  tests/{workspace,artifact,lineage,signal_market}_tests.move
```

---

## 12. Gas Optimization

- MemberCap-gated mint touches **no shared object** → parallel, minimal gas, no consensus on workspace.
- One-PTB `commit_backtest(cap, dataset, strategy, result_blob, hashes, clock)` = 1 artifact mint + freeze + 2 edges → amortizes per-PTB overhead.
- `metadata` capped 512B (Move `assert!`).
- Frozen objects: no ongoing storage-rebate complexity for the user; one-time storage fee at mint.

---

## 13. Tool Integration Plan

| Need | Tool | MVP |
|---|---|---|
| Blob storage | **Walrus** (aggregator HTTP) | ✅ |
| Encrypted IP | **Seal** (`seal_approve` policy) | ✅ (cut-able) |
| Wallet/onboarding | **zkLogin** + `@mysten/dapp-kit` | ✅ |
| TS SDK | `@mysten/sui` (`Transaction`, gRPC) | ✅ |
| Custom indexer | in-house (gRPC events) | ✅ |
| DEX auto-execute | DeepBook | ❌ v2 |
| Name service | SuiNS | ❌ optional |
| Agent memory | MemWal | ❌ v1 |

---

## 14. Data Layer Decision

| Concern | Choice | Why |
|---|---|---|
| Current object state | **gRPC** | GA, primary; JSON-RPC removed Apr 2026 |
| Ad-hoc frontend queries | GraphQL (beta) | acceptable for one-off lookups |
| Live DAG / historical aggregation | **custom indexer** over gRPC events | low-latency live updates + dedup; ~50–80 LOC |

---

## 15. Open Items

1. **Seal in MVP** (C2) — confirm 4-week feasibility at end W2; fallback documented §3.3.
2. **zkLogin vs dapp-kit** as primary — zkLogin for demo polish, dapp-kit always available.
3. **Indexer persistence** — in-memory MVP (rebuild from gRPC on restart); Postgres v1.
4. **Fee split governance** — fixed 5% MVP; governance-set v1 (`BUSINESS_SPEC §14 Q1`).
5. **Backtest engine** — vectorbt MVP; NautilusTrader event-driven realism evaluated v2 (`§14 Q2`).

---

## 16. Appendix — Module Dependency

```
workspace (leaf)  ◄── artifact  ◄── lineage
                          ▲
                          └──── signal_market
```
No cycles. `lineage` reads `Artifact.created_at_ms`; `signal_market` reads `Artifact.encrypted`; both depend on `artifact`; `artifact` depends on `workspace` (cap type only).

---

**End v0.2.** Next: hand off to `sui-developer` — implement `workspace` first (smallest dependency, blocks all others), then `artifact` → `lineage` → `signal_market`.
