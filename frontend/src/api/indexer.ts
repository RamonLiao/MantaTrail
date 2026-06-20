import { fetchJson, postJson } from './client';
import type { ArtifactRow, Graph, WorkspaceRow } from '../domain/types';

export const getHealth = () => fetchJson<{ cursor: string | null }>('/health');
export const getWorkspaces = async () =>
  (await fetchJson<{ workspaces: WorkspaceRow[] }>('/workspaces')).workspaces;
export const getGraph = (wsId: string) =>
  fetchJson<Graph>(`/workspaces/${wsId}/graph`);
export const getArtifact = (id: string) =>
  fetchJson<ArtifactRow>(`/artifacts/${id}`);
export const getArtifactsByDigest = (digest: string) =>
  fetchJson<{ artifacts: ArtifactRow[] }>(`/artifacts/by-digest/${digest}`);

export interface RunBacktestResponse {
  unsignedPtb: string;
  network: 'testnet';
  expectedTargets: string[];
  summary: string;
  stats: Record<string, unknown>;
}
export const runBacktest = (b: { datasetId: string; strategyId: string; params: Record<string, unknown> }) =>
  postJson<RunBacktestResponse>('/backtest/run', b);
