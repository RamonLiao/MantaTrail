import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runWriterOnce } from './writer.ts';
import { MemStore } from './store/mem.ts';
import type { EventSource, PollResult } from './source/types.ts';
import type { Cursor, RawEvent } from './types.ts';

function ev(type: string, seq: string, json: Record<string, unknown>): RawEvent {
  return { type, txDigest: 'T1', eventSeq: seq, parsedJson: json };
}

class FakeSource implements EventSource {
  constructor(private pages: PollResult[]) {}
  calls: (Cursor | null)[] = [];
  async poll(cursor: Cursor | null): Promise<PollResult> {
    this.calls.push(cursor);
    return this.pages.shift() ?? { events: [], cursor: cursor ?? { txDigest: '', eventSeq: '' }, hasMore: false };
  }
}

const wsEvent = ev('X::workspace::WorkspaceCreated', '0', { workspace_id: '0xw', owner: '0xo', name: 'd', created_at_ms: '1' });

test('runWriterOnce drains all pages and advances cursor', async () => {
  const store = new MemStore();
  const src = new FakeSource([
    { events: [wsEvent], cursor: { txDigest: 'T1', eventSeq: '0' }, hasMore: true },
    { events: [ev('X::workspace::MemberChanged', '1', { workspace_id: '0xw', member: '0xm', added: true })], cursor: { txDigest: 'T1', eventSeq: '1' }, hasMore: false },
  ]);
  await runWriterOnce(src, store);
  assert.deepEqual(await store.getCursor(), { txDigest: 'T1', eventSeq: '1' });
  assert.equal((await store.listWorkspaces()).length, 1);
  assert.equal(src.calls[0], null); // first poll uses persisted cursor (none yet)
});

test('a bad event aborts the batch; cursor not advanced (fail-loud)', async () => {
  const store = new MemStore();
  const src = new FakeSource([{ events: [wsEvent, ev('X::bogus::Nope', '1', {})], cursor: { txDigest: 'T1', eventSeq: '1' }, hasMore: false }]);
  await assert.rejects(runWriterOnce(src, store), /unknown event type/);
  assert.equal(await store.getCursor(), null);
  assert.equal((await store.listWorkspaces()).length, 0); // whole batch rolled back
});

test('empty page is a no-op', async () => {
  const store = new MemStore();
  const src = new FakeSource([{ events: [], cursor: { txDigest: '', eventSeq: '' }, hasMore: false }]);
  await runWriterOnce(src, store);
  assert.equal(await store.getCursor(), null);
});
