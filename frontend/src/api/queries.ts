import { useQuery } from '@tanstack/react-query';
import { getGraph, getHealth, getWorkspaces } from './indexer';

export const useWorkspaces = () => useQuery({ queryKey: ['workspaces'], queryFn: getWorkspaces });
export const useGraph = (wsId: string) =>
  useQuery({ queryKey: ['graph', wsId], queryFn: () => getGraph(wsId), enabled: !!wsId });
export const useHealth = () =>
  useQuery({ queryKey: ['health'], queryFn: getHealth, refetchInterval: 5000 });
