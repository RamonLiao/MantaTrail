import { fetchJson } from './client';
import type { Graph, WorkspaceRow } from '../domain/types';

export const getHealth = () => fetchJson<{ cursor: string | null }>('/health');
export const getWorkspaces = async () =>
  (await fetchJson<{ workspaces: WorkspaceRow[] }>('/workspaces')).workspaces;
export const getGraph = (wsId: string) =>
  fetchJson<Graph>(`/workspaces/${wsId}/graph`);
