import { NavLink, useParams } from 'react-router-dom';

const ITEMS = [
  { to: 'lineage', label: 'Lineage' },
  { to: 'artifacts', label: 'Artifacts' },
  { to: 'backtest', label: 'Backtest' },
  { to: 'market', label: 'Marketplace' },
  { to: 'agents', label: 'Agents' },
  { to: 'settings', label: 'Settings' },
];

export function SideNav() {
  const { wsId } = useParams();
  return (
    <nav className="w-[220px] border-r border-border bg-surface py-2" aria-label="Primary">
      {ITEMS.map((i) => (
        <NavLink key={i.to} to={`/w/${wsId}/${i.to}`}
          className={({ isActive }) =>
            `flex items-center h-9 px-3 text-sm ${isActive ? 'text-glow-cyan bg-selected' : 'text-text-mid hover:text-text-hi'}`}>
          {i.label}
        </NavLink>
      ))}
    </nav>
  );
}
