# QuantLab — Threat Model

> Companion to `docs/specs/2026-05-30-quantlab-system-spec.md` (v0.2).
> Scope: Move package `quantlab` (workspace, artifact, lineage, signal_market) + off-chain orchestrator/indexer.

## Trust boundaries

1. **User wallet ↔ chain** — user signs all PTBs; QuantLab is non-custodial. Orchestrator builds *unsigned* txs only.
2. **Orchestrator ↔ Walrus** — orchestrator computes the content hash from the exact bytes it uploads. A malicious orchestrator could mint a hash for different bytes, but the **independent verifier** (LP) re-fetches + re-hashes — that is the security guarantee, not the orchestrator's honesty.
3. **Seal key servers** — threshold t-of-n; no single server can release a decryption key. Access decided by on-chain `seal_approve` dry-run.

## Asset inventory

| Asset | Confidentiality | Integrity | Availability |
|---|---|---|---|
| Lineage DAG (objects+events) | public | **critical** (frozen) | high |
| Blob bytes (Walrus) | public, or Seal-encrypted | critical (hash-anchored) | medium (cache mitigates) |
| Strategy IP (encrypted) | **critical** (Seal) | critical | medium |
| Capabilities (Owner/Member) | n/a | **critical** | n/a |
| Subscription payments (SUI) | n/a | critical | n/a |

## STRIDE-style enumeration

### Spoofing
- **Impersonate a member** → mint requires owned `MemberCap`; caps are `key`-only (no `store`) so cannot be `public_transfer`'d. Mitigated.
- **Fake seller in listing** → `list()` requires `MemberCap` of the artifact's workspace; `seller` set from `ctx.sender`. Mitigated.

### Tampering
- **Mutate artifact post-mint** → `public_freeze_object` makes it immutable. Mitigated.
- **Swap blob bytes after minting** → Walrus content-addressed; hash mismatch detectable by any verifier. Mitigated by design (detect, not prevent).
- **Forge content hash at mint** → orchestrator-computed; LP re-verifies. Residual: trust-on-first-use until first independent verify. Documented.

### Repudiation
- **Deny producing a backtest** → every mint/edge emits an event with `creator` + `created_at_ms` from `Clock`; immutable. Mitigated.

### Information disclosure
- **Leak strategy IP** → Seal threshold encryption; plaintext never leaves seller's orchestrator; only `seal_approve`-passing subscribers get key shares. Mitigated.
- **Metadata leak** → `metadata` is public by design (≤512B, no secrets). Convention-enforced.

### Denial of service
- **Walrus aggregator down** → LRU cache + pre-staged demo blobs. Mitigated for demo; production needs SLA pinning (enterprise tier).
- **Shared-object write contention** → mints use owned `MemberCap`, never touch the shared `Workspace`; only membership changes mutate it (rare). Mitigated by design (C1).
- **LLM cost exhaustion** → 3-iteration cap, Haiku for Researcher. Mitigated.

### Elevation of privilege
- **Member → owner** → admin actions require `OwnerCap`; `MemberCap` cannot grant members. Mitigated.
- **Owner locks/grief workspace** → MVP single-owner accepted risk; v1 multisig `OwnerCap`. Residual (MVP).

## Red-team attack vectors (core contracts)

| # | Vector | Class | Defense |
|---|---|---|---|
| 1 | Cross-workspace edge insertion | object manipulation | `add_edge` asserts `from/to/cap` share `workspace_id` → `E_WORKSPACE_MISMATCH` |
| 2 | Look-ahead bias (backdated parent) | economic/fraud | `assert!(from.created_at_ms < to.created_at_ms)` vs `Clock` → `E_TEMPORAL_ORDER` |
| 3 | Subscription replay across listings | access bypass | `assert!(sub.listing_id == object::id(listing))` in `seal_approve` |
| 4 | Decrypt with expired subscription | access bypass | `assert!(clock.timestamp_ms() <= sub.expiry_ms)` → `E_EXPIRED` |
| 5 | Underpay subscription | economic | `assert!(coin::value(&pay) >= listing.price)` → `E_INSUFFICIENT_PAYMENT`; split computed in Move |

## Accepted / residual risks (MVP)

- **R1**: Single-owner workspace can grief members (v1 multisig).
- **R2**: A member can attest someone else's known blob — *by design*; content is what's verified, not uploader intent.
- **R3**: Re-attestation (same hash twice) allowed on-chain; indexer dedups for UI.
- **R4**: `seal_approve` signature must be verified against current `@mysten/seal` docs before implementation — Seal API still evolving.
- **R5**: Trust-on-first-use for orchestrator-computed hashes until first independent verify.

## Pre-deploy checklist

- [ ] All `assert!` paths covered by Move unit tests (`test_scenario` + `clock::create_for_testing`).
- [ ] Fuzz: random byte payloads, timestamp permutations, under/overpayment, malformed `seal_id`.
- [ ] `seal_approve` validated against live Seal SDK + a real key-server dry-run on testnet.
- [ ] `sui-dev-agents:audit` + `sui-security-guard` + `sui-red-team` run on `signal_market` (handles payment + access).
- [ ] Caps confirmed non-`store` in compiled bytecode.
