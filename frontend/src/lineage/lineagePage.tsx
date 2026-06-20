import { useParams } from 'react-router-dom';
import { useGraph } from '../api/queries';
import { LineageCanvas } from './LineageCanvas';

export function LineagePage() {
  const wsId = useParams().wsId as string;
  const { data, isLoading, isError } = useGraph(wsId);
  if (isLoading) return <div className="p-6 text-text-mid">Loading lineage…</div>;
  if (isError) return <div className="p-6 text-error">Failed to load lineage.</div>;
  if (!data || data.nodes.length === 0)
    return <div className="p-6 text-text-mid">No artifacts yet. Run your first backtest to start a trail.</div>;
  return <div className="h-full"><LineageCanvas graph={data} /></div>;
}
