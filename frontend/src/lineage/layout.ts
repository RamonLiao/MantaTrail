import Dagre from '@dagrejs/dagre';
import type { ArtifactRow, Graph } from '../domain/types';
import { transformKindLabel } from '../domain/enums';

export interface PositionedNode { id: string; position: { x: number; y: number }; data: { artifact: ArtifactRow }; }
export interface FlowEdge { id: string; source: string; target: string; label: string; }

const NODE_W = 180;
const NODE_H = 64;

export function layoutGraph(graph: Graph): { nodes: PositionedNode[]; edges: FlowEdge[] } {
  const g = new Dagre.graphlib.Graph().setDefaultEdgeLabel(() => ({}));
  g.setGraph({ rankdir: 'TB', nodesep: 60, ranksep: 80 });
  // Sort for deterministic layout regardless of API ordering.
  const nodes = [...graph.nodes].sort((a, b) => a.artifactId.localeCompare(b.artifactId));
  const edges = [...graph.edges].sort((a, b) => a.edgeId.localeCompare(b.edgeId));
  for (const n of nodes) g.setNode(n.artifactId, { width: NODE_W, height: NODE_H });
  for (const e of edges) g.setEdge(e.fromArtifact, e.toArtifact);
  Dagre.layout(g);
  return {
    nodes: nodes.map((artifact) => {
      const p = g.node(artifact.artifactId);
      return { id: artifact.artifactId, position: { x: p.x - NODE_W / 2, y: p.y - NODE_H / 2 }, data: { artifact } };
    }),
    edges: edges.map((e) => ({ id: e.edgeId, source: e.fromArtifact, target: e.toArtifact, label: transformKindLabel(e.transformKind) })),
  };
}
