import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runWriterOnce } from './writer.ts';
import { MemStore } from './store/mem.ts';
import type { EventSource, PollResult } from './source/types.ts';
import type { RawEvent } from './types.ts';

function ev(type: string, seq: string, json: Record<string, unknown>): RawEvent {
  return { type, txDigest: 'T1', eventSeq: seq, parsedJson: json };
}

class FakeSource implements EventSource {
  constructor(private pages: PollResult[]) {}
  calls: (string | null)[] = [];
  async poll(after: string | null): Promise<PollResult> {
    this.calls.push(after);
    return this.pages.shift() ?? { events: [], cursor: null, hasMore: false };
  }
}

const wsEvent = ev('X::workspace::WorkspaceCreated', '0', { workspace_id: '0xw', owner: '0xo', name: 'd', created_at_ms: '1' });

test('runWriterOnce drains all pages and advances the opaque cursor', async () => {
  const store = new MemStore();
  const src = new FakeSource([
    { events: [wsEvent], cursor: 'TOK_A', hasMore: true },
    { events: [ev('X::workspace::MemberChanged', '1', { workspace_id: '0xw', member: '0xm', added: true })], cursor: 'TOK_B', hasMore: false },
  ]);
  await runWriterOnce(src, store);
  assert.equal(await store.getCursor(), 'TOK_B'); // last page's opaque token
  assert.equal((await store.listWorkspaces()).length, 1);
  assert.equal(src.calls[0], null); // first poll uses persisted cursor (none yet)
  assert.equal(src.calls[1], 'TOK_A'); // second poll resumes after page 1's token
});

test('restart resumes from the persisted opaque token (I1 regression)', async () => {
  const store = new MemStore();
  await runWriterOnce(new FakeSource([{ events: [wsEvent], cursor: 'TOK_A', hasMore: false }]), store);
  // Simulate a process restart: brand-new source, same store.
  const src2 = new FakeSource([{ events: [ev('X::workspace::MemberChanged', '1', { workspace_id: '0xw', member: '0xm', added: true })], cursor: 'TOK_B', hasMore: false }]);
  await runWriterOnce(src2, store);
  assert.equal(src2.calls[0], 'TOK_A'); // the opaque token, NOT "T1:0" — that would 400 on live GraphQL
  assert.equal(await store.getCursor(), 'TOK_B');
});

test('a non-empty page with a null cursor fails loud (no silent genesis reset)', async () => {
  const store = new MemStore();
  const src = new FakeSource([{ events: [wsEvent], cursor: null, hasMore: false }]);
  await assert.rejects(runWriterOnce(src, store), /non-empty page returned null cursor/);
  assert.equal(await store.getCursor(), null);
});

test('a bad event aborts the batch; cursor not advanced (fail-loud)', async () => {
  const store = new MemStore();
  const src = new FakeSource([{ events: [wsEvent, ev('X::bogus::Nope', '1', {})], cursor: 'TOK_A', hasMore: false }]);
  await assert.rejects(runWriterOnce(src, store), /unknown event type/);
  assert.equal(await store.getCursor(), null);
  assert.equal((await store.listWorkspaces()).length, 0); // whole batch rolled back
});

test('empty page is a no-op', async () => {
  const store = new MemStore();
  const src = new FakeSource([{ events: [], cursor: null, hasMore: false }]);
  await runWriterOnce(src, store);
  assert.equal(await store.getCursor(), null);
});
