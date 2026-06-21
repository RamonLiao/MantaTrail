import type { ArtifactRow, EdgeRow, IndexedRow, ListingRow, SubscriptionRow, WorkspaceRow } from '../types.ts';
import type { Store } from './types.ts';

interface State {
  cursor: string | null;
  workspaces: Map<string, WorkspaceRow>;
  members: Map<string, boolean>; // key: `${ws}|${member}` -> latest added
  artifacts: Map<string, ArtifactRow>;
  artifactDigests: Map<string, string[]>; // txDigest -> artifactId[]
  edges: Map<string, EdgeRow>;
  listings: Map<string, ListingRow>;
  subs: Map<string, SubscriptionRow>; // key: `${tx}|${seq}`
}

function emptyState(): State {
  return { cursor: null, workspaces: new Map(), members: new Map(), artifacts: new Map(), artifactDigests: new Map(), edges: new Map(), listings: new Map(), subs: new Map() };
}
function clone(s: State): State {
  return {
    cursor: s.cursor,
    workspaces: new Map(s.workspaces),
    members: new Map(s.members),
    artifacts: new Map(s.artifacts),
    artifactDigests: new Map([...s.artifactDigests].map(([k, v]) => [k, [...v]])),
    edges: new Map(s.edges),
    listings: new Map(s.listings),
    subs: new Map(s.subs),
  };
}

/** In-memory Store for tests. commitBatch is all-or-nothing via a working copy that is swapped in only on success. */
export class MemStore implements Store {
  private state = emptyState();

  async init(): Promise<void> {}
  async close(): Promise<void> {}
  async getCursor(): Promise<string | null> {
    return this.state.cursor;
  }

  async commitBatch(rows: IndexedRow[], cursor: string): Promise<void> {
    const next = clone(this.state); // working copy; thrown error never touches this.state
    for (const r of rows) this.apply(next, r);
    next.cursor = cursor;
    this.state = next; // atomic swap
  }

  private apply(st: State, r: IndexedRow): void {
    switch (r.kind) {
      case 'workspace':
        st.workspaces.set(r.workspaceId, { workspaceId: r.workspaceId, owner: r.owner, name: r.name, createdAtMs: r.createdAtMs });
        break;
      case 'member_change':
        st.members.set(`${r.workspaceId}|${r.member}`, r.added);
        break;
      case 'artifact':
        st.artifacts.set(r.artifactId, {
          artifactId: r.artifactId,
          workspaceId: r.workspaceId,
          kind: r.artifactKind,
          walrusBlobIdHex: r.walrusBlobIdHex,
          contentHashHex: r.contentHashHex,
          creator: r.creator,
          createdAtMs: r.createdAtMs,
          encrypted: r.encrypted,
        });
        {
          const ids = st.artifactDigests.get(r.txDigest) ?? [];
          if (!ids.includes(r.artifactId)) ids.push(r.artifactId);
          st.artifactDigests.set(r.txDigest, ids);
        }
        break;
      case 'lineage_edge':
        st.edges.set(r.edgeId, { edgeId: r.edgeId, workspaceId: r.workspaceId, fromArtifact: r.fromArtifact, toArtifact: r.toArtifact, transformKind: r.transformKind, createdAtMs: r.createdAtMs });
        break;
      case 'listing':
        st.listings.set(r.listingId, { listingId: r.listingId, workspaceId: r.workspaceId, artifactId: r.artifactId, seller: r.seller, price: r.price, periodMs: r.periodMs });
        break;
      case 'subscription':
        st.subs.set(`${r.txDigest}|${r.eventSeq}`, { listingId: r.listingId, subscriber: r.subscriber, expiryMs: r.expiryMs, paid: r.paid });
        break;
      default: {
        const _exhaustive: never = r;
        throw new Error(`unknown row kind: ${JSON.stringify(_exhaustive)}`);
      }
    }
  }

  async listWorkspaces(): Promise<WorkspaceRow[]> {
    return [...this.state.workspaces.values()];
  }
  async getWorkspace(id: string): Promise<(WorkspaceRow & { members: string[] }) | null> {
    const ws = this.state.workspaces.get(id);
    if (!ws) return null;
    const members: string[] = [];
    for (const [key, added] of this.state.members) {
      const [w, m] = key.split('|');
      if (w === id && added && m) members.push(m);
    }
    return { ...ws, members };
  }
  async getGraph(workspaceId: string): Promise<{ nodes: ArtifactRow[]; edges: EdgeRow[] }> {
    const nodes = [...this.state.artifacts.values()].filter((a) => a.workspaceId === workspaceId);
    const edges = [...this.state.edges.values()].filter((e) => e.workspaceId === workspaceId);
    return { nodes, edges };
  }
  async getArtifact(id: string): Promise<ArtifactRow | null> {
    return this.state.artifacts.get(id) ?? null;
  }
  async getArtifactsByDigest(digest: string): Promise<ArtifactRow[]> {
    const ids = this.state.artifactDigests.get(digest) ?? [];
    return ids.map((id) => this.state.artifacts.get(id)!).filter(Boolean);
  }
  async listListings(): Promise<ListingRow[]> {
    return [...this.state.listings.values()];
  }
  async getSubscriptions(listingId: string): Promise<SubscriptionRow[]> {
    return [...this.state.subs.values()].filter((s) => s.listingId === listingId);
  }
}
