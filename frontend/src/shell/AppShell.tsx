import { useState } from 'react';
import { Outlet } from 'react-router-dom';
import { TopBar } from './TopBar';
import { SideNav } from './SideNav';
import { StatusBar } from './StatusBar';

export type ShellOutletContext = { panelCollapsed: boolean };

export function AppShell() {
  const [navCollapsed, setNavCollapsed] = useState(false);
  const [panelCollapsed, setPanelCollapsed] = useState(false);
  return (
    <div className="flex flex-col h-full bg-abyss">
      <TopBar navCollapsed={navCollapsed} onToggleNav={() => setNavCollapsed((c) => !c)} />
      <div className="flex flex-1 min-h-0">
        {!navCollapsed && <SideNav onTogglePanel={() => setPanelCollapsed((c) => !c)} />}
        <main className="flex-1 min-w-0 overflow-auto">
          <Outlet context={{ panelCollapsed: navCollapsed || panelCollapsed } satisfies ShellOutletContext} />
        </main>
      </div>
      <StatusBar />
    </div>
  );
}
