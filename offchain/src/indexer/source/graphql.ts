import type { RawEvent } from '../types.ts';
import type { EventSource, PollResult } from './types.ts';

// Wire shape confirmed against live testnet GraphQL (graphql.testnet.sui.io, 2026-06-18).
export interface GqlNode {
  contents: { type: { repr: string }; json: Record<string, unknown> };
  transaction: { digest: string };
  sequenceNumber: number | string;
}
export interface GqlEdge {
  /** Opaque pagination cursor for this edge (== pageInfo.endCursor on the last edge). */
  cursor: string;
  node: GqlNode;
}
export interface GqlResponse {
  data?: { events: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; edges: GqlEdge[] } };
  errors?: { message: string }[];
}

export type GqlExecutor = (query: string, vars: Record<string, unknown>) => Promise<GqlResponse>;

export interface GraphqlSourceOpts {
  endpoint: string;
  packageId: string;
  execute?: GqlExecutor;
}

// Filter by `type: <package>` (NOT `emittingModule` — that arg does not exist;
// the EventFilter input has `module`/`type`). Event payload is under `contents`
// (a MoveValue: `type.repr` + parsed `json`); the tx digest is `transaction.digest`.
export const QUERY = `
query($pkg: String!, $after: String) {
  events(filter: { type: $pkg }, after: $after, first: 50) {
    pageInfo { hasNextPage endCursor }
    edges {
      cursor
      node { contents { type { repr } json } transaction { digest } sequenceNumber }
    }
  }
}`;

export function mapResponse(res: GqlResponse): PollResult {
  if (res.errors?.length) throw new Error(`graphql error: ${res.errors.map((e) => e.message).join('; ')}`);
  if (!res.data) throw new Error('graphql: empty data');
  const conn = res.data.events;
  const events: RawEvent[] = conn.edges.map((e) => ({
    type: e.node.contents.type.repr,
    parsedJson: e.node.contents.json,
    txDigest: e.node.transaction.digest,
    eventSeq: String(e.node.sequenceNumber),
  }));
  // Resume token is the opaque connection cursor, NOT {txDigest,eventSeq}.
  // Empty page -> null (writer never commits an empty page, so this is unused).
  const cursor = events.length ? conn.pageInfo.endCursor : null;
  return { events, cursor, hasMore: conn.pageInfo.hasNextPage };
}

export class GraphqlEventSource implements EventSource {
  private readonly endpoint: string;
  private readonly packageId: string;
  private readonly execute: GqlExecutor;

  constructor(opts: GraphqlSourceOpts) {
    this.endpoint = opts.endpoint;
    this.packageId = opts.packageId;
    this.execute = opts.execute ?? this.httpExecute.bind(this);
  }

  private async httpExecute(query: string, vars: Record<string, unknown>): Promise<GqlResponse> {
    const res = await fetch(this.endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query, variables: vars }),
    });
    if (!res.ok) throw new Error(`graphql http ${res.status}`);
    return (await res.json()) as GqlResponse;
  }

  async poll(after: string | null): Promise<PollResult> {
    const res = await this.execute(QUERY, { pkg: this.packageId, after });
    return mapResponse(res);
  }
}
