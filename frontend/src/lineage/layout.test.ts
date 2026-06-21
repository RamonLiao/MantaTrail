import { layoutGraph } from './layout';
import type { Graph } from '../domain/types';

const g: Graph = {
  nodes: [
    { artifactId: '0xds', workspaceId: '0xw', kind: 0, walrusBlobIdHex: '', contentHashHex: '', creator: '', createdAtMs: '1', encrypted: false },
    { artifactId: '0xst', workspaceId: '0xw', kind: 1, walrusBlobIdHex: '', contentHashHex: '', creator: '', createdAtMs: '2', encrypted: false },
    { artifactId: '0xre', workspaceId: '0xw', kind: 2, walrusBlobIdHex: '', contentHashHex: '', creator: '', createdAtMs: '3', encrypted: false },
  ],
  edges: [
    { edgeId: '0xe1', workspaceId: '0xw', fromArtifact: '0xds', toArtifact: '0xre', transformKind: 1, createdAtMs: '3' },
    { edgeId: '0xe2', workspaceId: '0xw', fromArtifact: '0xst', toArtifact: '0xre', transformKind: 1, createdAtMs: '3' },
  ],
};

test('layout positions every node and is deterministic', () => {
  const a = layoutGraph(g);
  const b = layoutGraph(g);
  expect(a.nodes).toHaveLength(3);
  expect(a.nodes.every((n) => Number.isFinite(n.position.x) && Number.isFinite(n.position.y))).toBe(true);
  expect(a).toEqual(b); // deterministic
});

test('edges preserve parent->child direction and label', () => {
  const { edges } = layoutGraph(g);
  const e = edges.find((x) => x.id === '0xe1')!;
  expect(e.source).toBe('0xds');
  expect(e.target).toBe('0xre');
  expect(e.label).toBe('Backtest');
});

test('result node sits below its parents (top-down)', () => {
  const { nodes } = layoutGraph(g);
  const y = (id: string) => nodes.find((n) => n.id === id)!.position.y;
  expect(y('0xre')).toBeGreaterThan(y('0xds'));
  expect(y('0xre')).toBeGreaterThan(y('0xst'));
});
