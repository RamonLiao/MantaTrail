# QuantLab — System Architecture Specification

> **⚠ SUPERSEDED by `docs/specs/2026-05-30-quantlab-system-spec.md` (v0.2).** Kept for history. v0.2 changes: owned/frozen Artifacts + MemberCap (was DOF), Seal+marketplace in MVP, full roadmap. See v0.2 §0.

> **Version**: 0.1 (MVP-targeted, hackathon 4-week window)
> **Date**: 2026-05-28
> **Source business spec**: `BUSINESS_SPEC.md` (Walrus track)
> **Protocol target**: Sui v1.72.2 / Protocol 124 (testnet), v1.71.1 / Protocol 123 (mainnet, May 2026)
> **Scope**: This document covers the MVP slice only. v1/v2 items from BUSINESS_SPEC §7 are listed under "Deferred" and not architected here.

---

## 1. Executive Summary

QuantLab anchors quant-research artifacts (datasets, strategies, backtest results, reviews) into a **content-addressed lineage DAG** on Sui, with the bytes themselves held in **Walrus**. The MVP delivers a single demonstrable loop: ingest one SUI/USDC candle dataset → author one mean-reversion strategy → run backtest → write equity curve / trade log to Walrus → record every step as on-chain `Artifact` + `LineageEdge` objects → visualize the DAG → tamper-test by re-hashing a blob.

**Architecture in one paragraph**: A React + dApp-kit frontend talks to a Node/TS orchestrator that runs two LLM-driven agents (Researcher, Backtester). The Backtester wraps **vectorbt** in a Python worker. Each artifact is erasure-coded to Walrus via the aggregator HTTP API, then the orchestrator submits a PTB that mints an `Artifact` object and (if applicable) a `LineageEdge` linking to its parent(s). The frontend reads lineage via an indexer fed by Sui events (gRPC primary, GraphQL beta for ad-hoc queries). All on-chain state lives in a single shared `Workspace` object that owns artifacts via dynamic object fields.

---

## 2. Architectural Goals & Non-Goals

**Goals**
- G1. Every artifact a user sees is verifiable: `sha256(walrus_blob) == artifact.hash` on-chain.
- G2. Lineage is a strict DAG with deterministic ordering: parent artifacts have strictly earlier Sui-clock timestamps than children (prevents look-ahead bias claims).
- G3. MVP runs end-to-end on **testnet** with no custodial assumptions — user signs all PTBs from their wallet.
- G4. Demo-friendly: tamper-test produces a visible hash mismatch in <5s.

**Non-goals (MVP)**
- NG1. Seal-encrypted strategy IP (deferred to v1).
- NG2. Signal marketplace / payment flows (deferred to v1).
- NG3. Multi-asset, multi-strategy template library (one asset pair, one strategy template).
- NG4. MemWal persistent agent memory (deferred to v1).
- NG5. Live trading / paper-trading bridges (deferred to v2).
- NG6. Compliance PDF export (deferred to v1).

---

## 3. System Overview

```
┌───────────────────────────────────────────────────────────────────────┐
│                          Frontend (React + dApp-kit)                  │
│   - Lineage DAG view (React-Flow)                                     │
│   - Strategy authoring form                                           │
│   - Tamper-verify button (re-hash blob, compare on-chain hash)        │
└─────────┬────────────────────────────────────┬────────────────────────┘
          │ wallet sign (PTB)                  │ indexer queries
          ▼                                    ▼
┌──────────────────────────┐         ┌─────────────────────────────────┐
│  Orchestrator (Node/TS)  │         │  Indexer (Node/TS)              │
│  - Agent runner          │         │  - Subscribes to Move events    │
│  - PTB builder           │         │  - Builds DAG materialized view │
│  - Walrus client wrapper │         │  - Serves REST/JSON to frontend │
└──────┬───────────┬───────┘         └────────────────┬────────────────┘
       │           │                                  │
       │           ▼                                  │
       │   ┌────────────────────────┐                 │
       │   │ Backtester worker (Py) │                 │
       │   │  - vectorbt engine     │                 │
       │   │  - reads dataset blob  │                 │
       │   │  - writes result blob  │                 │
       │   └────────┬───────────────┘                 │
       │            │                                 │
       ▼            ▼                                 ▼
┌──────────────────────────┐         ┌─────────────────────────────────┐
│   Walrus (blobs)         │         │   Sui (lineage objects + events)│
│  - dataset CSV / parquet │ ◄─────► │  - Workspace (shared)           │
│  - strategy .py source   │  hash   │  - Artifact { cid, hash, kind } │
│  - equity curve JSON     │  match  │  - LineageEdge { from, to }     │
│  - trade log JSON        │         │  - Events for indexer           │
└──────────────────────────┘         └─────────────────────────────────┘
```

---

## 4. Move Module Design

Package name: `quantlab`. Single package, 3 modules. Upgradeable via `UpgradeCap` retained by deployer.

### 4.1 Module `quantlab::workspace`

```
public struct Workspace has key {
    id: UID,
    owner: address,
    members: VecSet<address>,      // write-allowed addresses
    root_artifacts: vector<ID>,    // top-level (no parent) artifact IDs
    artifact_count: u64,
}

public struct OwnerCap has key, store {
    id: UID,
    workspace_id: ID,
}
```

- `Workspace` is a **shared object** so multiple members can submit transactions concurrently. Sui's single-writer optimization does not apply, but each PTB only touches one workspace + its new children, so contention is bounded.
- `OwnerCap` is **owned**. Holder can add/remove members. Transfer-restricted to prevent capability laundering: no `public_transfer` in MVP; use a Move-level `transfer_owner_cap(cap, new_owner, ctx)` that emits an event.

### 4.2 Module `quantlab::artifact`

```
public struct Artifact has key, store {
    id: UID,
    workspace_id: ID,
    walrus_blob_id: vector<u8>,    // Walrus blob ID (32 bytes)
    content_hash: vector<u8>,      // sha256 of the canonical blob bytes
    kind: u8,                      // 0=Dataset, 1=Strategy, 2=Result, 3=Review
    creator: address,
    created_at_ms: u64,            // from sui::clock::Clock
    metadata: String,              // small JSON: name, schema hint, agent run id
}
```

- Stored as a **dynamic object field** under the parent `Workspace`. Rationale: keeps workspace as the addressable root for indexers, and allows enumeration via off-chain indexer without needing each artifact to be a shared object (cheaper consensus).
- `kind` is `u8` with named constants in module — Move 2024 enums work too, but `u8` keeps cross-language ABI trivial for the indexer.
- `content_hash` is **mandatory** and must be computed client-side from the exact bytes uploaded to Walrus, before the mint PTB is constructed.

### 4.3 Module `quantlab::lineage`

```
public struct LineageEdge has key, store {
    id: UID,
    workspace_id: ID,
    from_artifact: ID,
    to_artifact: ID,
    transform_kind: u8,            // 0=Backtest, 1=Review, 2=Iteration, 3=Ingestion
    created_at_ms: u64,
}
```

- Edges are **separate objects** rather than fields on `Artifact` for two reasons:
  1. Many-to-one edges (a backtest result has 2 parents: dataset + strategy) are natural — just emit 2 edges.
  2. Append-only edge log is what the indexer streams; artifacts don't get mutated.
- Edge creation **enforces** `from.created_at_ms < to.created_at_ms` via an `assert!` against on-chain `Clock`. This is the look-ahead-bias guard.
- Edges live under the workspace as dynamic fields, keyed by `(from_artifact, to_artifact)`.

### 4.4 Events

```
public struct ArtifactCreated has copy, drop {
    workspace_id: ID, artifact_id: ID, kind: u8,
    walrus_blob_id: vector<u8>, content_hash: vector<u8>,
    creator: address, created_at_ms: u64,
}
public struct LineageEdgeCreated has copy, drop {
    workspace_id: ID, edge_id: ID,
    from_artifact: ID, to_artifact: ID, transform_kind: u8,
}
public struct WorkspaceMemberChanged has copy, drop {
    workspace_id: ID, member: address, added: bool,
}
```

### 4.5 Error codes

```
const E_NOT_MEMBER: u64 = 1;
const E_HASH_LENGTH: u64 = 2;          // != 32 bytes
const E_BLOB_ID_LENGTH: u64 = 3;
const E_TEMPORAL_ORDER: u64 = 4;       // child timestamp <= parent
const E_WORKSPACE_MISMATCH: u64 = 5;   // edge crosses workspaces
const E_DUPLICATE_EDGE: u64 = 6;
```

### 4.6 Capabilities & permission model

- **Write** (mint artifact, add edge): caller `tx_context::sender` must be in `Workspace.members` OR equal `Workspace.owner`.
- **Admin** (members management, future emergency pause): requires `OwnerCap`.
- **Read**: implicit (all objects are shared/dynamic-field readable; events are public).
- No upgrade-time migration in MVP — schema is frozen for the demo.

---

## 5. Storage Strategy (Walrus)

| Artifact kind | Size estimate | Storage         | Notes |
|---|---|---|---|
| Dataset (SUI/USDC 1-min candles, ~30 days) | ~10 MB | Walrus (erasure-coded) | Stored as Parquet for column-pruning during backtest |
| Strategy source (.py)                       | ~5 KB  | Walrus | Small but kept on Walrus for uniform verification path |
| Equity curve (JSON, per-bar)                | ~500 KB | Walrus | |
| Trade log (JSON)                            | ~50–200 KB | Walrus | |
| Artifact metadata (name, schema hint)       | < 1 KB | **Inline on Sui** (`Artifact.metadata: String`) | Avoids extra Walrus round-trip for DAG view |

**Walrus client path**:
- Frontend / orchestrator uses Walrus aggregator HTTP gateway (PUT for store, GET for fetch).
- Epoch length for blob storage in MVP: minimum epochs supported by testnet (we don't need long retention for the demo).
- The orchestrator caches blob_id → bytes in a local LRU (Redis or in-memory) so the tamper-verify demo does not depend on aggregator latency.

**Hashing convention**: SHA-256 over the exact bytes uploaded. For datasets we canonicalize by sorting Parquet row-groups by timestamp before upload, so two ingestions of the same source produce the same hash.

---

## 6. Off-chain Components

### 6.1 Orchestrator (Node/TS)

Responsibilities:
- Host the two MVP agents (Researcher, Backtester).
- Build PTBs for artifact + edge minting; return unsigned tx bytes to frontend wallet.
- Wrap Walrus client (upload, fetch, hash compute).
- Expose REST endpoints: `POST /strategy/propose`, `POST /backtest/run`, `GET /workspace/:id/dag`.

Tech: Node 20, TypeScript, `@mysten/sui` SDK (`Transaction`, not legacy `TransactionBlock`). No DB in MVP — indexer holds materialized state.

### 6.2 Backtester worker (Python)

- Subprocess invoked from orchestrator via local job queue (BullMQ in-process; Redis only if we time-box it within week 3).
- Loads dataset Parquet from Walrus (via orchestrator local cache or aggregator), executes vectorbt strategy, writes equity curve + trade log JSON, returns blob IDs + hashes.
- Deterministic seeding: every backtest gets a `seed` parameter stored in `Artifact.metadata` so re-runs are bit-identical.

**Why vectorbt over backtrader**: BUSINESS_SPEC §9 evidence (vectorized, ~100–1000× faster, actively maintained). For MVP this matters less for speed than for **API ergonomics under LLM tool-use** — vectorbt's `Portfolio.from_signals(...)` is one call the Researcher-agent can emit cleanly.

### 6.3 Indexer (Node/TS)

- Subscribes to `ArtifactCreated` and `LineageEdgeCreated` events via Sui gRPC subscription (GA in v1.72.2).
- Maintains an in-process adjacency list keyed by `workspace_id`.
- Serves `GET /workspace/:id/dag` returning nodes + edges JSON for React-Flow.
- Reconnect logic: on disconnect, replay from last seen checkpoint via gRPC historical query.

**Why custom indexer instead of GraphQL beta**: GraphQL beta is fine for ad-hoc queries but we need a live-updating DAG with low latency. A 50-line custom indexer over gRPC events is simpler than wiring GraphQL subscriptions.

### 6.4 Agents (LLM tool-use)

| Agent | Model | Tools available |
|---|---|---|
| Researcher | Haiku 4.5 (cost cap) | `propose_strategy(asset, template, params)`, returns a strategy source string |
| Backtester | (no LLM — deterministic Python) | invoked by orchestrator |

Reviewer + Compliance deferred to v1 (BUSINESS_SPEC §7).

Iteration cap: max 3 Researcher loops per session to bound LLM cost.

---

## 7. End-to-End Data Flow (UC-1: Verifiable Backtest)

```
User                Frontend       Orchestrator     Walrus       Sui
 │                    │                │              │           │
 │ click "Ingest CSV" │                │              │           │
 ├───────────────────►│                │              │           │
 │                    │ POST /ingest   │              │           │
 │                    ├───────────────►│              │           │
 │                    │                │ PUT blob     │           │
 │                    │                ├─────────────►│           │
 │                    │                │ blob_id+hash │           │
 │                    │                │◄─────────────┤           │
 │                    │                │ build PTB: mint Artifact │
 │                    │ tx bytes       │              │           │
 │                    │◄───────────────┤              │           │
 │ wallet sign        │                │              │           │
 │◄───────────────────┤                │              │           │
 │ sign + execute     │                │              │           │
 ├───────────────────►│ exec ─────────────────────────────────────►│
 │                    │                │              │  Artifact │
 │                    │                │              │   event ──┘
 │                    │                │   indexer picks up event, DAG updates
 │                    │ (websocket push from indexer)              │
 │                    │◄──────────────────────────────────────────┐│
 │ same flow repeats for strategy → backtest → result + 2 edges  ││
```

Tamper test (demo finale): user clicks a DAG node → frontend fetches Walrus blob → recomputes SHA-256 → compares to `Artifact.content_hash` from indexer. Match = green check, mismatch = red.

---

## 8. Security Considerations

| Threat | Vector | Mitigation |
|---|---|---|
| Hash forgery | User uploads blob A but mints artifact with hash of blob B | Hash is computed in orchestrator (not user-supplied) and the upload+mint flow shares the same buffer. For the LP-side independent verifier, the verifier re-fetches and re-hashes — that's the demo's whole point. |
| Look-ahead bias claim | User mints a strategy artifact, then backdates its parent dataset | `LineageEdge` constructor `assert!(from.created_at_ms < to.created_at_ms)`; timestamps come from `sui::clock::Clock`, not user input. |
| Capability theft | Adversary obtains `OwnerCap` via airdrop / phishing transfer | Disable `public_transfer<OwnerCap>`; only Move-level transfer with event. |
| Member abuse | Stale member adds garbage artifacts | Owner can remove members; indexer can filter by trust threshold off-chain. (Not addressed at Move level in MVP.) |
| Walrus availability | Aggregator down → demo bricks | Local LRU cache of demo blobs; pre-stage the demo dataset before the pitch. |
| LLM cost runaway | Researcher loops forever | Hard cap 3 iterations / session; Haiku 4.5 not Opus for the agent. |
| Reentrancy | Move doesn't have reentrancy in the EVM sense | N/A — Move's resource model + linear types prevent the class. |
| Integer overflow | `artifact_count` overflow | `u64` is sufficient (2^64 artifacts); no arithmetic on user input that could overflow. |

**Red-team list (≤5 attack vectors, per project rules)**:
1. **Edge insertion across workspaces** → `E_WORKSPACE_MISMATCH` check on edge constructor.
2. **Duplicate edges to inflate apparent lineage** → `E_DUPLICATE_EDGE` via dynamic field key collision.
3. **Member adds artifact pointing at someone else's blob** → still valid; the *content* is what's verified, not the uploader's intent. Documented as a feature (anyone can attest to a known blob).
4. **OwnerCap holder demotes all members and locks workspace** → out of scope for MVP, surfaced in v1 as multi-sig owner.
5. **Replay of identical artifact (same hash, same workspace)** → allowed by design (re-attestation); indexer dedupes for UI but on-chain keeps both.

---

## 9. Testing Strategy

- **Move unit tests**: every `assert!` path. Use `sui::test_scenario` + `sui::clock::create_for_testing`.
- **Move integration tests**: full ingest → strategy → backtest → 2 edges scenario.
- **Orchestrator tests**: mock Walrus client, hash compute determinism, PTB construction snapshot test.
- **End-to-end test**: testnet-deployed package + a scripted run that asserts indexer-observed DAG matches expected shape.
- **Monkey/fuzz** (per project rule): random byte payloads to artifact mint, random timestamp permutations to edge creation, expect proper error codes.

Gas tracking via `sui-dev-agents:gas` after MVP feature freeze (week 3).

---

## 10. Deployment Plan

- **Week 1**: Move modules + unit tests on **devnet**.
- **Week 2**: Orchestrator + Walrus integration + frontend skeleton. Deploy package to **testnet**.
- **Week 3**: Agents, indexer, lineage DAG UI, tamper-verify button. Feature freeze.
- **Week 4**: Demo polish, dry runs, fallback offline mode (cached blobs) in case testnet/Walrus aggregator is flaky.

No mainnet deployment in MVP. `UpgradeCap` retained by deployer in a hardware wallet (post-hackathon).

Package layout:
```
move/quantlab/
  Move.toml
  sources/
    workspace.move
    artifact.move
    lineage.move
  tests/
    workspace_tests.move
    artifact_tests.move
    lineage_tests.move
```

---

## 11. Gas Optimization Notes

- Storing artifacts as dynamic fields on `Workspace` (vs each artifact being its own shared object) saves consensus on artifact mints — only the workspace ID is the shared input, the new artifact is created and attached in the same PTB.
- `metadata: String` capped at 512 bytes in MVP (enforced client-side; if abused, add Move-level `assert!`).
- Batch mint helper `mint_result_with_edges(workspace, dataset_id, strategy_id, result_blob, ...)` does 1 artifact + 2 edges in one PTB — saves per-PTB overhead during backtest commit.

---

## 12. Tool Integration Plan

| Need | SUI tool | MVP? |
|---|---|---|
| Blob storage | **Walrus** (aggregator HTTP) | ✅ |
| Wallet UX | `@mysten/dapp-kit` (React) | ✅ |
| TS SDK | `@mysten/sui` (`Transaction`, gRPC client) | ✅ |
| Encrypted IP | Seal | ❌ v1 |
| OAuth login | zkLogin | ❌ v1 |
| NFT marketplace primitives | Kiosk | ❌ (signal-marketplace v1) |
| DEX integration | DeepBook | ❌ v2 |
| Name service | SuiNS | ❌ optional v1 |
| Custom indexer | (in-house) | ✅ (50 LOC over gRPC events) |

---

## 13. Open Items / Decisions Still Needed

1. **Workspace shared vs single-writer**: MVP picks shared. If contention is observed in week-3 load test, fallback is one workspace per user (owned object on the owner). Decision deadline: end of week 2.
2. **Indexer persistence**: in-memory only for MVP demo (rebuild from gRPC on restart). Acceptable since demo workspace fits in RAM.
3. **Researcher LLM provider**: Claude Haiku 4.5 baseline; cost cap $2 per demo run. Revisit if quality insufficient.
4. **Strategy template DSL**: MVP hard-codes mean-reversion parameter shape; v1 introduces a typed template registry. Documented in BUSINESS_SPEC §14 open questions #2 — punt for hackathon.

---

## 14. Appendix — Module Dependency

```
quantlab::workspace  ◄── quantlab::artifact  ◄── quantlab::lineage
        ▲                       ▲
        │                       │
        └───── frontend / orchestrator (off-chain) ─────┘
```

No circular dependencies. `lineage` depends on `artifact` (reads `created_at_ms`); `artifact` depends on `workspace` (membership check); `workspace` is leaf.

---

**End of spec v0.1.** Next step: hand off to `sui-developer` to implement `quantlab::workspace` first (smallest dependency, blocks the other two modules).
