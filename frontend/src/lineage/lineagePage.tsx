import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import type { ReactFlowInstance } from '@xyflow/react';
import { useGraph } from '../api/queries';
import { LineageCanvas } from './LineageCanvas';
import { BacktestForm } from '../backtest/BacktestForm';
import { useBacktestRun } from '../backtest/useBacktestRun';
import { NodeInspector } from '../inspector/NodeInspector';
import { fetchBlob } from '../verifier/walrusBlob';
import type { ArtifactRow } from '../domain/types';

function StageStrip({ stage, error }: { stage: string; error?: string }) {
  if (stage === 'idle') return null;
  const labels: Record<string, string> = {
    building: 'Building transaction…',
    'awaiting-signature': 'Awaiting wallet signature…',
    submitted: 'On-chain confirming…',
    finalized: 'Waiting for indexer…',
    indexed: 'Indexed — new artifact ready.',
    focused: 'Indexed — new artifact ready.',
    error: `Error: ${error ?? 'unknown'}`,
    timeout: `Timeout: ${error ?? 'indexer took too long'}`,
  };
  const isErr = stage === 'error' || stage === 'timeout';
  return (
    <div
      className={`px-4 py-2 text-sm border-b border-border bg-surface ${isErr ? 'text-red-400' : 'text-text-hi'}`}
      role="status"
      aria-live="polite"
    >
      {labels[stage] ?? stage}
    </div>
  );
}

export function LineagePage() {
  const wsId = useParams().wsId as string;
  const { data, isLoading, isError } = useGraph(wsId);
  const { state, run, lastParams } = useBacktestRun();
  const queryClient = useQueryClient();
  const rfRef = useRef<ReactFlowInstance | null>(null);
  const prevStageRef = useRef('');
  const [selected, setSelected] = useState<ArtifactRow | null>(null);
  const [navCollapsed, setNavCollapsed] = useState(false);

  // Invalidate graph query exactly once when we reach 'indexed'
  useEffect(() => {
    if (state.stage === 'indexed' && prevStageRef.current !== 'indexed') {
      prevStageRef.current = 'indexed';
      queryClient.invalidateQueries({ queryKey: ['graph', wsId] });
    } else if (state.stage !== 'indexed') {
      prevStageRef.current = state.stage;
    }
  }, [state.stage, queryClient, wsId]);

  // Eager verify-all: prime the LRU cache so per-node useVerify resolves without re-fetch
  useEffect(() => {
    if (!data) return;
    for (const node of data.nodes) {
      fetchBlob(node.walrusBlobIdHex).catch(() => { /* badge will show cannot-verify; never throw */ });
    }
  }, [data]);

  const highlightedId =
    state.stage === 'indexed' || state.stage === 'focused' ? state.artifactId : undefined;

  const handleNodeClick = useCallback((artifact: ArtifactRow) => {
    setSelected(artifact);
    if (!rfRef.current) return;
    const nodes = rfRef.current.getNodes();
    const node = nodes.find((n) => n.id === artifact.artifactId);
    if (node) {
      // Nudge left ~190px (half drawer width) so selected node isn't occluded
      rfRef.current.setCenter(
        node.position.x + (node.width ?? 120) / 2 - 190,
        node.position.y + (node.height ?? 60) / 2,
        { zoom: 1.2, duration: 400 },
      );
    }
  }, []);

  const handleFocus = useCallback(() => {
    if (!state.artifactId || !rfRef.current) return;
    const nodes = rfRef.current.getNodes();
    const node = nodes.find((n) => n.id === state.artifactId);
    if (node) {
      rfRef.current.setCenter(
        node.position.x + (node.width ?? 120) / 2,
        node.position.y + (node.height ?? 60) / 2,
        { zoom: 1.2, duration: 600 },
      );
    }
  }, [state.artifactId]);

  return (
    <div className="flex flex-col h-full">
      <StageStrip stage={state.stage} error={state.error} />
      <div className="flex flex-1 overflow-hidden">
        {/* Sidebar (collapsible) */}
        {navCollapsed ? (
          <div className="w-8 flex-shrink-0 border-r border-border bg-surface flex flex-col items-center pt-3">
            <button
              aria-label="Expand panel"
              onClick={() => setNavCollapsed(false)}
              className="text-white/50 hover:text-white"
              title="Expand panel"
            >
              ›
            </button>
          </div>
        ) : (
        <aside className="w-72 flex-shrink-0 border-r border-border bg-surface flex flex-col overflow-y-auto">
          <div className="flex justify-end px-2 pt-2">
            <button
              aria-label="Collapse panel"
              onClick={() => setNavCollapsed(true)}
              className="text-white/50 hover:text-white"
              title="Collapse panel"
            >
              ‹
            </button>
          </div>
          <BacktestForm onRun={run} />
          {(state.stage === 'error' || state.stage === 'timeout') && lastParams && (
            <div className="px-4 pb-4">
              <button
                onClick={() => run(lastParams)}
                className="w-full h-9 rounded px-4 text-sm font-medium bg-cyan-700 text-white hover:bg-cyan-600"
              >
                Retry
              </button>
            </div>
          )}
          {highlightedId && (
            <div className="px-4 pb-4">
              <button
                onClick={handleFocus}
                className="w-full h-9 rounded px-4 text-sm font-medium bg-cyan-700 text-white hover:bg-cyan-600"
              >
                Focus new artifact
              </button>
            </div>
          )}
        </aside>
        )}
        {/* Canvas + NodeInspector drawer */}
        <div className="relative flex-1 h-full">
          {isLoading && <div className="p-6 text-text-mid">Loading lineage…</div>}
          {isError && <div className="p-6 text-error">Failed to load lineage.</div>}
          {!isLoading && !isError && (!data || data.nodes.length === 0) && (
            <div className="p-6 text-text-mid">No artifacts yet. Run your first backtest to start a trail.</div>
          )}
          {!isLoading && !isError && data && data.nodes.length > 0 && (
            <LineageCanvas
              graph={data}
              highlightedId={highlightedId}
              onReady={(rf) => { rfRef.current = rf; }}
              onNodeClick={handleNodeClick}
            />
          )}
          <NodeInspector artifact={selected} onClose={() => setSelected(null)} />
        </div>
      </div>
    </div>
  );
}
