import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import type { ArtifactRow, EdgeRow, IndexedRow, ListingRow, SubscriptionRow, WorkspaceRow } from '../types.ts';
import type { Store } from './types.ts';

const SCHEMA_PATH = fileURLToPath(new URL('./schema.sql', import.meta.url));

function rowToArtifact(x: Record<string, unknown>): ArtifactRow {
  return { artifactId: x.artifact_id as string, workspaceId: x.workspace_id as string, kind: x.kind as number, walrusBlobIdHex: x.walrus_blob_id as string, contentHashHex: x.content_hash as string, creator: x.creator as string, createdAtMs: x.created_at_ms as string, encrypted: x.encrypted as boolean };
}

export class PgStore implements Store {
  private readonly pool: pg.Pool;
  constructor(connectionString: string) {
    this.pool = new pg.Pool({ connectionString });
  }

  async init(): Promise<void> {
    await this.pool.query(readFileSync(SCHEMA_PATH, 'utf8'));
  }
  async close(): Promise<void> {
    await this.pool.end();
  }
  async truncateAll(): Promise<void> {
    await this.pool.query('TRUNCATE workspaces, member_changes, artifacts, lineage_edges, listings, subscriptions, cursor');
  }

  async getCursor(): Promise<string | null> {
    const r = await this.pool.query<{ page_token: string }>('SELECT page_token FROM cursor WHERE id = 0');
    return r.rows[0]?.page_token ?? null;
  }

  async commitBatch(rows: IndexedRow[], cursor: string): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      for (const r of rows) await this.applyRow(client, r);
      await client.query(
        `INSERT INTO cursor (id, page_token) VALUES (0, $1)
         ON CONFLICT (id) DO UPDATE SET page_token = EXCLUDED.page_token`,
        [cursor],
      );
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  private async applyRow(c: pg.PoolClient, r: IndexedRow): Promise<void> {
    switch (r.kind) {
      case 'workspace':
        await c.query(
          `INSERT INTO workspaces (workspace_id, owner, name, created_at_ms, tx_digest, event_seq)
           VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (workspace_id) DO NOTHING`,
          [r.workspaceId, r.owner, r.name, r.createdAtMs, r.txDigest, r.eventSeq],
        );
        return;
      case 'member_change':
        await c.query(
          `INSERT INTO member_changes (tx_digest, event_seq, workspace_id, member, added)
           VALUES ($1,$2,$3,$4,$5) ON CONFLICT (tx_digest, event_seq) DO NOTHING`,
          [r.txDigest, r.eventSeq, r.workspaceId, r.member, r.added],
        );
        return;
      case 'artifact':
        await c.query(
          `INSERT INTO artifacts (artifact_id, workspace_id, kind, walrus_blob_id, content_hash, creator, created_at_ms, encrypted, tx_digest, event_seq)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (artifact_id) DO NOTHING`,
          [r.artifactId, r.workspaceId, r.artifactKind, r.walrusBlobIdHex, r.contentHashHex, r.creator, r.createdAtMs, r.encrypted, r.txDigest, r.eventSeq],
        );
        return;
      case 'lineage_edge':
        await c.query(
          `INSERT INTO lineage_edges (edge_id, workspace_id, from_artifact, to_artifact, transform_kind, created_at_ms, tx_digest, event_seq)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (edge_id) DO NOTHING`,
          [r.edgeId, r.workspaceId, r.fromArtifact, r.toArtifact, r.transformKind, r.createdAtMs, r.txDigest, r.eventSeq],
        );
        return;
      case 'listing':
        await c.query(
          `INSERT INTO listings (listing_id, workspace_id, artifact_id, seller, price, period_ms, tx_digest, event_seq)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (listing_id) DO NOTHING`,
          [r.listingId, r.workspaceId, r.artifactId, r.seller, r.price, r.periodMs, r.txDigest, r.eventSeq],
        );
        return;
      case 'subscription':
        await c.query(
          `INSERT INTO subscriptions (tx_digest, event_seq, listing_id, subscriber, expiry_ms, paid)
           VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (tx_digest, event_seq) DO NOTHING`,
          [r.txDigest, r.eventSeq, r.listingId, r.subscriber, r.expiryMs, r.paid],
        );
        return;
      default: {
        const _exhaustive: never = r;
        throw new Error(`unknown row kind: ${JSON.stringify(_exhaustive)}`);
      }
    }
  }

  async listWorkspaces(): Promise<WorkspaceRow[]> {
    const r = await this.pool.query('SELECT workspace_id, owner, name, created_at_ms FROM workspaces ORDER BY created_at_ms');
    return r.rows.map((x) => ({ workspaceId: x.workspace_id, owner: x.owner, name: x.name, createdAtMs: x.created_at_ms }));
  }
  async getWorkspace(id: string): Promise<(WorkspaceRow & { members: string[] }) | null> {
    const w = await this.pool.query('SELECT workspace_id, owner, name, created_at_ms FROM workspaces WHERE workspace_id = $1', [id]);
    const row = w.rows[0];
    if (!row) return null;
    // current membership = latest `added` per member, by insertion order
    // (ingest_seq). NOT by (tx_digest, event_seq): those are TEXT → lexicographic
    // ('10' < '2') and tx_digest base58 ≠ chain order.
    const m = await this.pool.query(
      `SELECT DISTINCT ON (member) member, added FROM member_changes
       WHERE workspace_id = $1
       ORDER BY member, ingest_seq DESC`,
      [id],
    );
    const members = m.rows.filter((x) => x.added).map((x) => x.member);
    return { workspaceId: row.workspace_id, owner: row.owner, name: row.name, createdAtMs: row.created_at_ms, members };
  }
  async getGraph(workspaceId: string): Promise<{ nodes: ArtifactRow[]; edges: EdgeRow[] }> {
    const a = await this.pool.query('SELECT * FROM artifacts WHERE workspace_id = $1', [workspaceId]);
    const e = await this.pool.query('SELECT * FROM lineage_edges WHERE workspace_id = $1', [workspaceId]);
    return {
      nodes: a.rows.map(rowToArtifact),
      edges: e.rows.map((x) => ({ edgeId: x.edge_id, workspaceId: x.workspace_id, fromArtifact: x.from_artifact, toArtifact: x.to_artifact, transformKind: x.transform_kind, createdAtMs: x.created_at_ms })),
    };
  }
  async getArtifact(id: string): Promise<ArtifactRow | null> {
    const r = await this.pool.query('SELECT * FROM artifacts WHERE artifact_id = $1', [id]);
    const x = r.rows[0];
    return x ? rowToArtifact(x) : null;
  }
  async getArtifactsByDigest(digest: string): Promise<ArtifactRow[]> {
    const { rows } = await this.pool.query(
      `SELECT artifact_id, workspace_id, kind, walrus_blob_id, content_hash,
              creator, created_at_ms, encrypted
         FROM artifacts WHERE tx_digest = $1`,
      [digest],
    );
    return rows.map(rowToArtifact);
  }
  async listListings(): Promise<ListingRow[]> {
    const r = await this.pool.query('SELECT * FROM listings');
    return r.rows.map((x) => ({ listingId: x.listing_id, workspaceId: x.workspace_id, artifactId: x.artifact_id, seller: x.seller, price: x.price, periodMs: x.period_ms }));
  }
  async getSubscriptions(listingId: string): Promise<SubscriptionRow[]> {
    const r = await this.pool.query('SELECT * FROM subscriptions WHERE listing_id = $1', [listingId]);
    return r.rows.map((x) => ({ listingId: x.listing_id, subscriber: x.subscriber, expiryMs: x.expiry_ms, paid: x.paid }));
  }
}
