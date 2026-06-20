import { useHealth } from '../api/queries';

export function StatusBar() {
  const { data } = useHealth();
  return (
    <footer data-testid="status-bar"
      className="h-7 flex items-center px-3 gap-3 border-t border-border bg-surface text-[11px] font-mono text-text-mid">
      <span className={data?.cursor ? 'text-ok' : 'text-text-lo'}>● indexer {data?.cursor ? 'synced' : 'idle'}</span>
      {data?.cursor && <span className="truncate max-w-[240px]">cursor {data.cursor}</span>}
      <span className="ml-auto">testnet</span>
    </footer>
  );
}
