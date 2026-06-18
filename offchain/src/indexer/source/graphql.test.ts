import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GraphqlEventSource, mapResponse, type GqlResponse } from './graphql.ts';

// Wire shape confirmed against live testnet GraphQL (graphql.testnet.sui.io, 2026-06-18):
// events -> edges[] -> { cursor (opaque), node{ contents{type{repr} json}, transaction{digest}, sequenceNumber } }.
const fixture: GqlResponse = {
  data: {
    events: {
      pageInfo: { hasNextPage: true, endCursor: 'eyJ0IjoxLCJlIjowfQ==' },
      edges: [
        {
          cursor: 'eyJ0IjoxLCJlIjowfQ==',
          node: {
            contents: { type: { repr: '0xPKG::workspace::WorkspaceCreated' }, json: { workspace_id: '0xw', owner: '0xo', name: 'demo', created_at_ms: '1' } },
            transaction: { digest: 'D1' },
            sequenceNumber: 0,
          },
        },
      ],
    },
  },
};

test('mapResponse extracts RawEvent[] + opaque page-token cursor + hasMore', () => {
  const out = mapResponse(fixture);
  assert.equal(out.events.length, 1);
  assert.equal(out.events[0]?.type, '0xPKG::workspace::WorkspaceCreated');
  // dedup key still carried per-row (a different namespace from the page token)
  assert.equal(out.events[0]?.txDigest, 'D1');
  assert.equal(out.events[0]?.eventSeq, '0');
  assert.equal(out.hasMore, true);
  // resume cursor is the OPAQUE endCursor, never `${txDigest}:${eventSeq}`
  assert.equal(out.cursor, 'eyJ0IjoxLCJlIjowfQ==');
});

test('mapResponse returns null cursor for an empty page (never persisted by writer)', () => {
  const empty: GqlResponse = { data: { events: { pageInfo: { hasNextPage: false, endCursor: null }, edges: [] } } };
  assert.equal(mapResponse(empty).cursor, null);
});

test('poll passes the opaque after-token straight through to the executor', async () => {
  let seenVars: Record<string, unknown> | undefined;
  const src = new GraphqlEventSource({
    endpoint: 'http://x',
    packageId: '0xPKG',
    execute: async (_q, vars) => {
      seenVars = vars;
      return fixture;
    },
  });
  const res = await src.poll('eyJ0IjowLCJlIjo1fQ==');
  assert.equal(seenVars?.after, 'eyJ0IjowLCJlIjo1fQ=='); // opaque token, unmodified
  assert.equal(seenVars?.pkg, '0xPKG');
  assert.equal(res.events.length, 1);
});

test('GraphQL errors fail loud', async () => {
  const src = new GraphqlEventSource({ endpoint: 'http://x', packageId: '0xPKG', execute: async () => ({ errors: [{ message: 'boom' }] }) as GqlResponse });
  await assert.rejects(src.poll(null), /graphql error: boom/);
});
