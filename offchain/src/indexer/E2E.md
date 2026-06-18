# Indexer manual e2e gate — ✅ PASSED 2026-06-18

Prereqs: Postgres up; `.env` has PACKAGE_ID, DATABASE_URL, SUI_GRAPHQL_URL.
⚠ **Endpoint:** `https://sui-testnet.mystenlabs.com/graphql` no longer resolves.
Use **`https://graphql.testnet.sui.io/graphql`** (verified live 2026-06-18).

## GraphQL `events` wire shape — CONFIRMED (was a best guess; fixed to reality)
Probe used (`graphql.testnet.sui.io`, pkg `0x94b7…b3b3`):
   curl -s $SUI_GRAPHQL_URL -H 'content-type: application/json' \
     -d '{"query":"query($t:String!){events(filter:{type:$t},first:1){pageInfo{hasNextPage endCursor} edges{cursor node{contents{type{repr} json} sequenceNumber transaction{digest}}}}}","variables":{"t":"'"$PACKAGE_ID"'"}}' | jq
Confirmed corrections now baked into `source/graphql.ts`:
- filter arg is **`type`** (package address), NOT `emittingModule` (no such field;
  EventFilter inputs are `module`/`type`/sender/checkpoint bounds).
- payload nests under **`contents`** (a MoveValue): `contents.type.repr` + `contents.json`.
  NOT top-level `type{repr}`/`json`.
- tx digest is **`transaction.digest`**, NOT `transactionBlock.digest`.
- iterate **`edges{cursor node{…}}`** (need per-edge opaque cursor), not bare `nodes`.
- `sequenceNumber` is a number (UInt53).
- `vector<u8>` (`walrus_blob_id`/`content_hash`) in `json` = **standard base64**
  (`+`/`/`/`=`), same as gRPC → `decodeBytes32` unchanged, decodes to 32B → 64-hex.

## Pagination cursor namespace (review I1) — CONFIRMED + FIXED
Sui connection cursors ARE opaque base64 (`{"t":checkpoint,"e":idx}`). Feeding
`"<txDigest>:<eventSeq>"` to `after` returns `graphql error: Failed to parse
"String": Invalid Base64` (observed live). Fix shipped:
- `mapResponse` returns `pageInfo.endCursor` (opaque) as `PollResult.cursor`;
  source passes it straight to `after`. `{txDigest,eventSeq}` is kept ONLY as the
  per-row DB dedup key (different namespace). `cursor` table column → `page_token TEXT`.
- **Restart-resume verified live:** ran writer→drain (2 ws / 6 artifacts / 2 edges /
  1 member / 1 listing / 1 sub, 0 errors), killed it, restarted with the persisted
  opaque token → 0 errors, counts unchanged (no reprocessing, no gaps). The known
  2026-06-15 lineage reproduced: DATASET `0xf78316…`→result `0xcd5c7e9a715a…` +
  STRATEGY `0x7611…`→same result, both TF_BACKTEST, content hashes match on-chain.

Note (review I2/I3): an empty page with `hasMore:true` would stall the drain (safe —
no cursor corruption, since empty pages never reach `commitBatch`). Not observed with
`first:50` filtered queries.

## Run
1. set -a; source offchain/.env; set +a
2. npm run indexer:writer   # in one shell — watch it advance the cursor
3. npm run indexer:reader   # in another
4. curl 127.0.0.1:8742/health                 -> cursor present, advancing
5. curl 127.0.0.1:8742/workspaces             -> known workspaces
6. curl 127.0.0.1:8742/workspaces/<WS>/graph  -> nodes include the e2e DATASET/STRATEGY
   artifacts + result; edges match the commit_backtest lineage (2 edges).
   Cross-check artifact_id + content_hash hex against the on-chain values in
   tasks/progress.md (2026-06-15 e2e: result artifact 0xcd5c7e9a715a…).

## Pass criteria
- cursor advances and persists across a writer restart (no re-processing / no gaps).
- graph endpoint reproduces the known testnet lineage DAG with matching content hashes.
