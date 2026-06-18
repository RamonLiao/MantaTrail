import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GraphqlEventSource, mapResponse, type GqlResponse } from './graphql.ts';

// ⚠ best-guess shape of Sui GraphQL `events` connection — CONFIRM/ADJUST on e2e (Task 8).
const fixture: GqlResponse = {
  data: {
    events: {
      pageInfo: { hasNextPage: true, endCursor: 'CUR2' },
      nodes: [
        { type: { repr: '0xPKG::workspace::WorkspaceCreated' }, json: { workspace_id: '0xw', owner: '0xo', name: 'demo', created_at_ms: '1' }, transactionBlock: { digest: 'D1' }, sequenceNumber: 0 },
      ],
    },
  },
};

test('mapResponse extracts RawEvent[] + cursor + hasMore', () => {
  const out = mapResponse(fixture);
  assert.equal(out.events.length, 1);
  assert.equal(out.events[0]?.type, '0xPKG::workspace::WorkspaceCreated');
  assert.equal(out.events[0]?.txDigest, 'D1');
  assert.equal(out.events[0]?.eventSeq, '0');
  assert.equal(out.hasMore, true);
  assert.equal(out.cursor.eventSeq, '0');
});

test('poll passes after-cursor to the injected executor and returns mapped result', async () => {
  let seenVars: Record<string, unknown> | undefined;
  const src = new GraphqlEventSource({
    endpoint: 'http://x',
    packageId: '0xPKG',
    execute: async (_q, vars) => {
      seenVars = vars;
      return fixture;
    },
  });
  const res = await src.poll({ txDigest: 'D0', eventSeq: '5' });
  assert.equal(seenVars?.after, 'D0:5'); // cursor serialized for the `after` arg
  assert.equal(res.events.length, 1);
});

test('GraphQL errors fail loud', async () => {
  const src = new GraphqlEventSource({ endpoint: 'http://x', packageId: '0xPKG', execute: async () => ({ errors: [{ message: 'boom' }] }) as GqlResponse });
  await assert.rejects(src.poll(null), /graphql error: boom/);
});
