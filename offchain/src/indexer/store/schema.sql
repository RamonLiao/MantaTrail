CREATE TABLE IF NOT EXISTS workspaces (
  workspace_id  TEXT PRIMARY KEY,
  owner         TEXT NOT NULL,
  name          TEXT NOT NULL,
  created_at_ms NUMERIC(20,0) NOT NULL,
  tx_digest     TEXT NOT NULL,
  event_seq     TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS member_changes (
  ingest_seq   BIGSERIAL,
  tx_digest    TEXT NOT NULL,
  event_seq    TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  member       TEXT NOT NULL,
  added        BOOLEAN NOT NULL,
  PRIMARY KEY (tx_digest, event_seq)
);
-- ingest_seq = insertion order. The writer commits pages and rows in on-chain
-- order, so MAX(ingest_seq) per member is the latest add/remove. Do NOT order by
-- (tx_digest, event_seq): those are TEXT (lexicographic, e.g. '10' < '2') and
-- tx_digest base58 has no relation to chain order.
CREATE INDEX IF NOT EXISTS member_changes_ws ON member_changes (workspace_id, member, ingest_seq);
CREATE TABLE IF NOT EXISTS artifacts (
  artifact_id    TEXT PRIMARY KEY,
  workspace_id   TEXT NOT NULL,
  kind           SMALLINT NOT NULL,
  walrus_blob_id TEXT NOT NULL,
  content_hash   TEXT NOT NULL,
  creator        TEXT NOT NULL,
  created_at_ms  NUMERIC(20,0) NOT NULL,
  encrypted      BOOLEAN NOT NULL,
  tx_digest      TEXT NOT NULL,
  event_seq      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS artifacts_ws ON artifacts (workspace_id);
CREATE INDEX IF NOT EXISTS artifacts_digest ON artifacts (tx_digest);
CREATE TABLE IF NOT EXISTS lineage_edges (
  edge_id        TEXT PRIMARY KEY,
  workspace_id   TEXT NOT NULL,
  from_artifact  TEXT NOT NULL,
  to_artifact    TEXT NOT NULL,
  transform_kind SMALLINT NOT NULL,
  created_at_ms  NUMERIC(20,0) NOT NULL,
  tx_digest      TEXT NOT NULL,
  event_seq      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS edges_ws ON lineage_edges (workspace_id);
CREATE TABLE IF NOT EXISTS listings (
  listing_id   TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  artifact_id  TEXT NOT NULL,
  seller       TEXT NOT NULL,
  price        NUMERIC(20,0) NOT NULL,
  period_ms    NUMERIC(20,0) NOT NULL,
  tx_digest    TEXT NOT NULL,
  event_seq    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS listings_ws ON listings (workspace_id);
CREATE TABLE IF NOT EXISTS subscriptions (
  tx_digest   TEXT NOT NULL,
  event_seq   TEXT NOT NULL,
  listing_id  TEXT NOT NULL,
  subscriber  TEXT NOT NULL,
  expiry_ms   NUMERIC(20,0) NOT NULL,
  paid        NUMERIC(20,0) NOT NULL,
  PRIMARY KEY (tx_digest, event_seq)
);
CREATE INDEX IF NOT EXISTS subs_listing ON subscriptions (listing_id);
-- Resume cursor = opaque Sui GraphQL connection page token (fed to `after`).
-- NOT {tx_digest,event_seq}: those are the per-row dedup key (a different
-- namespace); connection cursors are opaque base64 ({"t":checkpoint,"e":idx}).
CREATE TABLE IF NOT EXISTS cursor (
  id         INTEGER PRIMARY KEY CHECK (id = 0),
  page_token TEXT NOT NULL
);
-- Migrate a pre-existing cursor(tx_digest,event_seq) DB: CREATE IF NOT EXISTS is a
-- no-op on the old shape, so getCursor() would crash with "page_token does not
-- exist". Add the column (nullable -> old row resyncs from genesis once, which is
-- correct: the old {tx,seq} value is meaningless as an opaque page token) and drop
-- the dead columns. Idempotent on a fresh DB. (No general migration framework — MVP
-- convention is CREATE IF NOT EXISTS; this guards the one read-path crash.)
ALTER TABLE cursor ADD COLUMN IF NOT EXISTS page_token TEXT;
ALTER TABLE cursor DROP COLUMN IF EXISTS tx_digest;
ALTER TABLE cursor DROP COLUMN IF EXISTS event_seq;
