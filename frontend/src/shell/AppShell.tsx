import { Outlet } from 'react-router-dom';
import { TopBar } from './TopBar';
import { SideNav } from './SideNav';
import { StatusBar } from './StatusBar';

export function AppShell() {
  return (
    <div className="flex flex-col h-full bg-abyss">
      <TopBar />
      <div className="flex flex-1 min-h-0">
        <SideNav />
        <main className="flex-1 min-w-0 overflow-auto"><Outlet /></main>
      </div>
      <StatusBar />
    </div>
  );
}
