import { useMemo } from 'react';
import { ReactFlow, Background, Controls, type Node, type Edge, type NodeTypes } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { layoutGraph } from './layout';
import { ArtifactNode } from './ArtifactNode';
import type { Graph } from '../domain/types';

const nodeTypes = { artifact: ArtifactNode } as unknown as NodeTypes;

export function LineageCanvas({ graph }: { graph: Graph }) {
  const { nodes, edges } = useMemo(() => {
    const laid = layoutGraph(graph);
    const flowNodes: Node[] = laid.nodes.map((n) => ({ id: n.id, type: 'artifact', position: n.position, data: n.data }));
    const flowEdges: Edge[] = laid.edges.map((e) => ({ id: e.id, source: e.source, target: e.target, label: e.label }));
    return { nodes: flowNodes, edges: flowEdges };
  }, [graph]);
  return (
    <div className="w-full h-full">
      <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} fitView proOptions={{ hideAttribution: true }}>
        <Background color="#1e2a44" gap={24} />
        <Controls />
      </ReactFlow>
    </div>
  );
}
