type Props = { navCollapsed: boolean; onToggleNav: () => void };

export function TopBar({ navCollapsed, onToggleNav }: Props) {
  return (
    <header className="h-12 flex items-center px-4 gap-3 border-b border-border bg-surface">
      <button
        type="button"
        onClick={onToggleNav}
        aria-label={navCollapsed ? 'Expand navigation' : 'Collapse navigation'}
        aria-pressed={!navCollapsed}
        title={navCollapsed ? 'Expand navigation' : 'Collapse navigation'}
        className="-ml-1 flex h-8 w-8 items-center justify-center rounded text-text-mid hover:text-text-hi hover:bg-selected"
      >
        <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
          <path d="M2 4.5h14M2 9h14M2 13.5h14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      </button>
      <span className="font-ui font-semibold text-text-hi">MantaTrail</span>
      <span className="ml-auto text-xs text-text-mid font-mono">testnet</span>
    </header>
  );
}
