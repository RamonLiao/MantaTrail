import { NavLink, useParams, useLocation } from 'react-router-dom';

const ITEMS = [
  { to: 'lineage', label: 'Lineage' },
  { to: 'artifacts', label: 'Artifacts' },
  { to: 'backtest', label: 'Backtest' },
  { to: 'market', label: 'Marketplace' },
  { to: 'agents', label: 'Agents' },
  { to: 'settings', label: 'Settings' },
];

export function SideNav({ onTogglePanel }: { onTogglePanel: () => void }) {
  const { wsId } = useParams();
  const { pathname } = useLocation();
  return (
    <nav className="w-[220px] border-r border-border bg-surface py-2" aria-label="Primary">
      {ITEMS.map((i) => {
        const to = `/w/${wsId}/${i.to}`;
        const active = pathname === to || pathname.startsWith(`${to}/`);
        return (
          <NavLink key={i.to} to={to}
            // Re-clicking the already-active item toggles its second-level panel
            // instead of re-navigating (router would no-op anyway).
            onClick={(e) => { if (active) { e.preventDefault(); onTogglePanel(); } }}
            className={({ isActive }) =>
              `flex items-center h-9 px-3 text-sm ${isActive ? 'text-glow-cyan bg-selected' : 'text-text-mid hover:text-text-hi'}`}>
            {i.label}
          </NavLink>
        );
      })}
    </nav>
  );
}
