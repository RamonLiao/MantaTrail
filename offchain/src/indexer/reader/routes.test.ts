import { test } from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { registerIndexerRoutes } from './routes.ts';
import { MemStore } from '../store/mem.ts';
import type { IndexedRow } from '../types.ts';

async function seeded(): Promise<MemStore> {
  const s = new MemStore();
  const rows: IndexedRow[] = [
    { kind: 'workspace', workspaceId: '0xw', owner: '0xo', name: 'demo', createdAtMs: '1', txDigest: 'T1', eventSeq: '0' },
    { kind: 'artifact', artifactId: '0xa1', workspaceId: '0xw', artifactKind: 0, walrusBlobIdHex: 'aa', contentHashHex: 'bb', creator: '0xo', createdAtMs: '2', encrypted: false, txDigest: 'T1', eventSeq: '1' },
    { kind: 'artifact', artifactId: '0xa2', workspaceId: '0xw', artifactKind: 2, walrusBlobIdHex: 'cc', contentHashHex: 'dd', creator: '0xo', createdAtMs: '3', encrypted: false, txDigest: 'T1', eventSeq: '2' },
    { kind: 'lineage_edge', edgeId: '0xe1', workspaceId: '0xw', fromArtifact: '0xa1', toArtifact: '0xa2', transformKind: 1, createdAtMs: '4', txDigest: 'T1', eventSeq: '3' },
  ];
  await s.commitBatch(rows, { txDigest: 'T1', eventSeq: '3' });
  return s;
}

test('GET /workspaces/:id/graph returns React-Flow nodes + edges', async () => {
  const app = Fastify();
  registerIndexerRoutes(app, await seeded());
  const res = await app.inject({ method: 'GET', url: '/workspaces/0xw/graph' });
  assert.equal(res.statusCode, 200);
  const body = res.json() as { nodes: unknown[]; edges: unknown[] };
  assert.equal(body.nodes.length, 2);
  assert.equal(body.edges.length, 1);
  await app.close();
});

test('GET /artifacts/:id 404 when missing', async () => {
  const app = Fastify();
  registerIndexerRoutes(app, await seeded());
  const ok = await app.inject({ method: 'GET', url: '/artifacts/0xa1' });
  assert.equal(ok.statusCode, 200);
  const miss = await app.inject({ method: 'GET', url: '/artifacts/0xZZ' });
  assert.equal(miss.statusCode, 404);
  await app.close();
});

test('GET /health reports cursor', async () => {
  const app = Fastify();
  registerIndexerRoutes(app, await seeded());
  const res = await app.inject({ method: 'GET', url: '/health' });
  assert.equal(res.statusCode, 200);
  assert.deepEqual((res.json() as { cursor: unknown }).cursor, { txDigest: 'T1', eventSeq: '3' });
  await app.close();
});
