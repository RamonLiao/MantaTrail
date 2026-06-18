import type { Cursor, RawEvent } from '../types.ts';
import type { EventSource, PollResult } from './types.ts';

export interface GqlNode {
  type: { repr: string };
  json: Record<string, unknown>;
  transactionBlock: { digest: string };
  sequenceNumber: number | string;
}
export interface GqlResponse {
  data?: { events: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: GqlNode[] } };
  errors?: { message: string }[];
}

export type GqlExecutor = (query: string, vars: Record<string, unknown>) => Promise<GqlResponse>;

export interface GraphqlSourceOpts {
  endpoint: string;
  packageId: string;
  execute?: GqlExecutor;
}

// ⚠ CONFIRM exact field names against the live testnet GraphQL schema on e2e (Task 8).
export const QUERY = `
query($pkg: String!, $after: String) {
  events(filter: { emittingModule: $pkg }, after: $after, first: 50) {
    pageInfo { hasNextPage endCursor }
    nodes { type { repr } json transactionBlock { digest } sequenceNumber }
  }
}`;

function serializeCursor(c: Cursor): string {
  return `${c.txDigest}:${c.eventSeq}`;
}

export function mapResponse(res: GqlResponse): PollResult {
  if (res.errors?.length) throw new Error(`graphql error: ${res.errors.map((e) => e.message).join('; ')}`);
  if (!res.data) throw new Error('graphql: empty data');
  const conn = res.data.events;
  const events: RawEvent[] = conn.nodes.map((n) => ({
    type: n.type.repr,
    parsedJson: n.json,
    txDigest: n.transactionBlock.digest,
    eventSeq: String(n.sequenceNumber),
  }));
  const last = events[events.length - 1];
  const cursor: Cursor = last ? { txDigest: last.txDigest, eventSeq: last.eventSeq } : { txDigest: '', eventSeq: '' };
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

  async poll(cursor: Cursor | null): Promise<PollResult> {
    const after = cursor ? serializeCursor(cursor) : null;
    const res = await this.execute(QUERY, { pkg: this.packageId, after });
    return mapResponse(res);
  }
}
