import { Navigate, useParams } from 'react-router-dom';
import { useWorkspaces } from '../api/queries';
import { LineagePage } from '../lineage/lineagePage';

export function RootRedirect() {
  const { data, isLoading } = useWorkspaces();
  if (isLoading) return <div className="p-6 text-text-mid">Loading workspaces…</div>;
  const first = data?.[0];
  if (!first) return <div className="p-6 text-text-mid">No workspaces yet.</div>;
  return <Navigate to={`/w/${first.workspaceId}/lineage`} replace />;
}

export { LineagePage };
export function useWsId() { return useParams().wsId as string; }
