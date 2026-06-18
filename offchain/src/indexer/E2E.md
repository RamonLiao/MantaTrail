# Indexer manual e2e gate

Prereqs: Postgres up; `.env` has PACKAGE_ID, DATABASE_URL, SUI_GRAPHQL_URL
(testnet, e.g. https://sui-testnet.mystenlabs.com/graphql).

## The one real unknown: GraphQL `events` wire shape
`source/graphql.ts` `QUERY` + `mapResponse` encode a best-guess of the Sui testnet
GraphQL `events` connection. CONFIRM before trusting indexed data:

1. Probe the live schema/shape:
   curl -s $SUI_GRAPHQL_URL -H 'content-type: application/json' \
     -d '{"query":"query($pkg:String!){events(filter:{emittingModule:$pkg},first:1){nodes{type{repr} json sequenceNumber transactionBlock{digest}}}}","variables":{"pkg":"'"$PACKAGE_ID"'"}}' | jq
2. Compare field names/nesting to `GqlNode` / `mapResponse`. If different, fix
   `QUERY` + `mapResponse` ONLY (rest of the pipeline is shape-agnostic).
3. Confirm `vector<u8>` (`walrus_blob_id`/`content_hash`) encoding in `json`.
   gRPC returned standard base64 (lessons.md 2026-06-15). If GraphQL differs,
   fix `decodeBytes32` in `parse.ts` ONLY.

## ⚠ Second unknown, coupled to the first: pagination cursor namespace (review I1)
`writer.ts` persists the dedup cursor as `{txDigest, eventSeq}` and `graphql.ts`
`serializeCursor` feeds `"<txDigest>:<eventSeq>"` to the `after` arg. **Sui GraphQL
connection cursors are opaque base64 tokens, NOT `digest:seq`** — `after:"D0:5"` will
likely be rejected/misread by the live endpoint, so resume-after-restart is UNPROVEN.
During the probe (step 1 above) also capture `pageInfo.endCursor` and a node's cursor:
- if `after` needs the opaque `endCursor`, change `mapResponse` to carry `endCursor`
  and have the source pass IT to `after` (keep `{txDigest,eventSeq}` only as the DB
  dedup key — the two are different namespaces, do not conflate them).
- verify restart-resume explicitly: stop the writer mid-stream, restart, confirm it
  resumes with no gaps and no reprocessing (this is the I1 acceptance test).

Note (review I2/I3): an empty page with `hasMore:true` would stall the drain (safe —
no cursor corruption, since empty pages never reach `commitBatch`). Not expected with
`first:50` filtered queries; revisit only if the probe shows server-side empty pages.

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
