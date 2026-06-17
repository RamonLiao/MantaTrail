# QuantLab Indexer — Design

> Track: Walrus (Sui Overflow 2026). Date: 2026-06-17. Branch: `feat/offchain-stack`.
> Status: approved design, pending implementation plan.

## Goal

Index all on-chain events emitted by the QuantLab Move package into Postgres, and
expose a read API so the frontend (React-Flow lineage DAG, tamper-verify, market
views) can query derived state without hitting the chain directly.

## Decisions (from brainstorming)

| # | Decision | Rationale |
|---|----------|-----------|
| D1 | **Hybrid route**: TS gRPC poller MVP behind a swappable `EventSource` interface | Reuse existing offchain TS stack; keep a clean upgrade path to the Rust `sui-indexer-alt-framework` later without touching Writer/Reader. |
| D2 | **PostgreSQL** storage | Schema reusable when/if upgrading to the official Rust framework (same DB). |
| D3 | **Index all 7 events** | Full coverage: lineage DAG + workspace membership + signal market. |
| D4 | **Two processes**: Writer (poll→DB) + Reader (Fastify REST), shared Postgres | Separation of concerns; Reader keeps serving history if Writer is down. |

## Architecture

```
gRPC (testnet) ──poll──▶ Writer process ──upsert(tx)──▶ Postgres ◀──read── Reader (Fastify) ──REST──▶ frontend
                         (cursor persisted)              (shared)
```

### Component boundaries

1. **EventSource** (`offchain/src/indexer/source/`) — upgrade seam.
   ```ts
   interface EventSource {
     poll(cursor: Cursor | null): Promise<{ events: IndexedEvent[]; cursor: Cursor }>;
   }
   ```
   - MVP impl `GrpcEventSource`: filters by `PACKAGE_ID`, pulls all 7 event types
     incrementally from a cursor.
   - Future impl (Rust framework / checkpoint stream) implements the same interface;
     Writer/Reader unchanged.
   - **Sole impl-time unknown**: the exact `@mysten/sui` v2 gRPC event-query TS API
     (JSON-RPC `queryEvents` was removed Apr 2026). Isolated here; verified on first
     real-machine run with a fail-loud probe (same approach as the e2e reader fix in
     `run_backtest_e2e.ts`).

2. **Parser** (`offchain/src/indexer/parse.ts`) — pure: one event → one typed row.
   Decodes `vector<u8>` fields (gRPC returns standard base64 strings, not number[];
   see `tasks/lessons.md` 2026-06-15) to `bytea` + hex.

3. **Store** (`offchain/src/indexer/store/`) — Postgres writes; idempotent upserts.

4. **Writer** (`offchain/src/indexer/writer.ts`) — poll loop + atomic batch commit.

5. **Reader** (`offchain/src/indexer/reader/`) — Fastify REST over the same DB.

## Data model (PostgreSQL)

Every row carries `tx_digest` + `event_seq` (globally unique) as the **idempotency
dedup key** — overlapping polls and restarts are safe.

| Table | PK / unique | Source event | Notes |
|-------|-------------|--------------|-------|
| `workspaces` | `workspace_id` | WorkspaceCreated | owner, name, created_at_ms |
| `member_changes` | `(tx_digest, event_seq)` | MemberChanged | event log; current membership = latest `added` per `(workspace_id, member)` |
| `artifacts` | `artifact_id` | ArtifactCreated | workspace_id, kind, walrus_blob_id (bytea+hex), content_hash (bytea+hex), creator, created_at_ms, encrypted |
| `lineage_edges` | `edge_id` | LineageEdgeCreated | workspace_id, from_artifact, to_artifact, transform_kind, created_at_ms |
| `listings` | `listing_id` | ListingCreated | workspace_id, artifact_id, seller, price, period_ms |
| `subscriptions` | `(tx_digest, event_seq)` | Subscribed | listing_id, subscriber, expiry_ms, paid (multiple subs allowed) |
| `cursor` | singleton | — | writer progress |

All writes use `INSERT … ON CONFLICT DO NOTHING` (object-id-keyed tables) or
`DO UPDATE` where late-arriving fields matter. Object-id columns indexed for queries;
`workspace_id` indexed on artifacts/edges/listings for graph assembly.

## Writer flow

Poll loop (interval via env, default ~2s):
1. `source.poll(cursor)` → batch of events + new cursor.
2. In a **single DB transaction**: upsert all rows across tables, then advance the
   cursor. Atomic — a crash never loses an event or skips a number.
3. Parse failure → abort the whole batch, do NOT advance cursor (fail-loud).

## Reader API (Fastify, standalone)

- `GET /workspaces` — list
- `GET /workspaces/:id` — meta + current members (derived from `member_changes`)
- `GET /workspaces/:id/graph` → `{ nodes, edges }` shaped for React-Flow — **core endpoint**
- `GET /artifacts/:id`
- `GET /listings` / `GET /listings/:id/subscriptions`
- `GET /health` — cursor lag (how far behind tip)

## Error handling / safety

- Idempotent upserts keyed on `(tx_digest, event_seq)` → re-poll overlap is harmless.
- Cursor advance is co-committed with data in one tx → no lost/skipped events on crash.
- Parse/decode failures abort the batch loudly; cursor stays put.
- Checkpointed testnet events are treated as final (no deep reorg handling — see Out of scope).

## Testing

- **Parser** unit tests: each event type → row, incl. `vector<u8>` base64 decode
  (guards against the 2026-06-15 gRPC base64 lesson).
- **Writer idempotency**: replay the same batch twice → no duplicate rows, cursor does not regress.
- **Reader**: graph assembly test (nodes+edges for a workspace).
- **Monkey**: out-of-order / duplicate / truncated event payloads, empty workspace,
  self-loop edge, multi-subscription.
- Tests encode *why* (Rule 9): e.g. idempotency test fails if dedup key changes;
  cursor-atomicity test fails if cursor advances on partial write.

## Out of scope (YAGNI)

- Genesis backfill (testnet data is small; cursor starts at 0 / deploy checkpoint).
- Prometheus metrics.
- Deep reorg handling.
- Frontend itself (separate task).

## Dependencies

- Local/Docker PostgreSQL.
- New offchain deps: a Postgres client (e.g. `pg`) — exact choice in the plan.
- Env: `PACKAGE_ID` (existing), `DATABASE_URL`, `INDEXER_POLL_MS`, gRPC endpoint (existing).
