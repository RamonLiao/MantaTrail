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
| D1 | **Hybrid route**: TS GraphQL poller MVP behind a swappable `EventSource` interface | Reuse existing offchain TS stack; GraphQL (beta) is the Protocol-124 indexer-designated query path; keep a clean upgrade path to the Rust `sui-indexer-alt-framework` later without touching Writer/Reader. |
| D2 | **PostgreSQL** storage | Schema reusable when/if upgrading to the official Rust framework (same DB). |
| D3 | **Index all 7 events** | Full coverage: lineage DAG + workspace membership + signal market. |
| D4 | **Two processes**: Writer (poll→DB) + Reader (Fastify REST), shared Postgres | Separation of concerns; Reader keeps serving history if Writer is down. |

## Architecture

```
GraphQL (testnet) ──poll──▶ Writer process ──upsert(tx)──▶ Postgres ◀──read── Reader (Fastify) ──REST──▶ frontend
                            (cursor persisted)              (shared)
```

### Component boundaries

1. **EventSource** (`offchain/src/indexer/source/`) — upgrade seam.
   ```ts
   interface EventSource {
     poll(cursor: Cursor | null): Promise<{ events: IndexedEvent[]; cursor: Cursor }>;
   }
   ```
   - MVP impl `GraphqlEventSource`: GraphQL (beta) is the data-layer path Protocol 124
     explicitly designates for indexers/frontends. Filters by `PACKAGE_ID`, pulls all 7
     event types incrementally via the `events` query's native cursor pagination.
   - Future impl (Rust `sui-indexer-alt-framework` / gRPC checkpoint stream) implements
     the same interface; Writer/Reader unchanged.
   - **Why GraphQL, not gRPC, for the MVP**: Protocol 124 data-layer split is
     gRPC = current-state reads (GA), GraphQL = frontend/indexer queries (beta),
     JSON-RPC `queryEvents` removed (Apr 2026). A clean "query events by package over
     gRPC" TS call likely does not exist — gRPC's event path is the checkpoint stream
     (push + client-side filter). GraphQL has a purpose-built `events` query with native
     cursors, so it lowers the impl-time risk from "API may not exist" to "beta API
     shape to confirm".
   - **Sole impl-time unknown**: the exact `@mysten/sui` v2 GraphQL `events` query shape
     + cursor field. Isolated here; verified on first real-machine run with a fail-loud
     probe (same approach as the e2e reader fix in `run_backtest_e2e.ts`).

2. **Parser** (`offchain/src/indexer/parse.ts`) — pure: one event → one typed row.
   Decodes `vector<u8>` fields (`walrus_blob_id`/`content_hash`) to `bytea` + hex. The
   exact GraphQL encoding (base64 vs hex vs byte array) is confirmed by the same probe
   as the source unknown above — the gRPC path returned standard base64 strings, not
   number[] (`tasks/lessons.md` 2026-06-15); GraphQL may differ, so decode is centralized
   in the parser and verified on first run.

3. **Store** (`offchain/src/indexer/store/`) — Postgres writes; idempotent upserts.

4. **Writer** (`offchain/src/indexer/writer.ts`) — poll loop + atomic batch commit.

5. **Reader** (`offchain/src/indexer/reader/`) — Fastify REST over the same DB.

## Data model (PostgreSQL)

Every row carries `tx_digest` + `event_seq` (globally unique) as the **idempotency
dedup key** — this is exactly Sui's native event cursor `{txDigest, eventSeq}`, so the
dedup key, the poll cursor, and the chain's own ordering are one and the same.
Overlapping polls and restarts are safe.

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
- Sui has deterministic finality: once an event is checkpointed it never reverts, so
  there is no reorg to handle — indexed rows are final by construction, not by approximation.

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
- Deep reorg handling (Sui has deterministic finality — N/A).
- Frontend itself (separate task).

## Upgrade-path notes (future Rust framework)

- `Processor::FANOUT` was removed (Protocol 118+); the Rust framework uses Adaptive
  Concurrency / `ConcurrencyConfig` — no fixed worker count when porting the writer.
- The Postgres schema is intentionally framework-agnostic so the same DB serves both
  the TS poller MVP and a later Rust checkpoint-stream processor.

## Dependencies

- Local/Docker PostgreSQL.
- New offchain deps: a Postgres client (e.g. `pg`) — exact choice in the plan.
- Env: `PACKAGE_ID` (existing), `DATABASE_URL`, `INDEXER_POLL_MS`, GraphQL endpoint
  (testnet, e.g. `https://sui-testnet.mystenlabs.com/graphql`).
