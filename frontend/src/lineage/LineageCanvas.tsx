import { useMemo } from 'react';
import { ReactFlow, Background, Controls, type Node, type Edge, type NodeTypes, type ReactFlowInstance } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { layoutGraph } from './layout';
import { ArtifactNode } from './ArtifactNode';
import type { ArtifactRow, Graph } from '../domain/types';

const nodeTypes = { artifact: ArtifactNode } as unknown as NodeTypes;

interface Props {
  graph: Graph;
  highlightedId?: string;
  onReady?: (rf: ReactFlowInstance) => void;
  onNodeClick?: (artifact: ArtifactRow) => void;
}

export function LineageCanvas({ graph, highlightedId, onReady, onNodeClick }: Props) {
  const { nodes, edges } = useMemo(() => {
    const laid = layoutGraph(graph);
    const flowNodes: Node[] = laid.nodes.map((n) => ({
      id: n.id,
      type: 'artifact',
      position: n.position,
      data: { ...n.data, highlighted: n.id === highlightedId },
    }));
    const flowEdges: Edge[] = laid.edges.map((e) => ({ id: e.id, source: e.source, target: e.target, label: e.label }));
    return { nodes: flowNodes, edges: flowEdges };
  }, [graph, highlightedId]);
  return (
    <div className="w-full h-full">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onInit={onReady}
        onNodeClick={(_, node) => onNodeClick?.((node.data as { artifact: ArtifactRow }).artifact)}
        proOptions={{ hideAttribution: true }}
      >
        <Background color="#1e2a44" gap={24} />
        <Controls />
      </ReactFlow>
    </div>
  );
}
