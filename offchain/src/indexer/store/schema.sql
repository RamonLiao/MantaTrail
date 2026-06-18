CREATE TABLE IF NOT EXISTS workspaces (
  workspace_id  TEXT PRIMARY KEY,
  owner         TEXT NOT NULL,
  name          TEXT NOT NULL,
  created_at_ms NUMERIC(20,0) NOT NULL,
  tx_digest     TEXT NOT NULL,
  event_seq     TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS member_changes (
  tx_digest    TEXT NOT NULL,
  event_seq    TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  member       TEXT NOT NULL,
  added        BOOLEAN NOT NULL,
  PRIMARY KEY (tx_digest, event_seq)
);
CREATE INDEX IF NOT EXISTS member_changes_ws ON member_changes (workspace_id, member);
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
CREATE TABLE IF NOT EXISTS cursor (
  id        INTEGER PRIMARY KEY CHECK (id = 0),
  tx_digest TEXT NOT NULL,
  event_seq TEXT NOT NULL
);
