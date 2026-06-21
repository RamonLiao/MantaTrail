import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useOutletContext } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, vi } from 'vitest';
import { AppShell, type ShellOutletContext } from './AppShell';

function PanelProbe() {
  const { panelCollapsed } = useOutletContext<ShellOutletContext>();
  return <div>panel:{panelCollapsed ? 'collapsed' : 'open'}</div>;
}

afterEach(() => vi.restoreAllMocks());

function renderShell() {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ cursor: 'tok', workspaces: [] }) }));
  const qc = new QueryClient();
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/w/0xw/lineage']}>
        <Routes><Route path="/w/:wsId" element={<AppShell />}><Route path="lineage" element={<div>page</div>} /></Route></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

// WHY: the hamburger must actually hide/show the primary nav, not just flip an icon —
// a collapse control that leaves the nav visible is the bug the user reported.
test('hamburger toggles primary nav visibility', () => {
  renderShell();
  expect(screen.getByRole('navigation')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Collapse navigation' }));
  expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Expand navigation' }));
  expect(screen.getByRole('navigation')).toBeInTheDocument();
});

// WHY: collapsing the first-level nav must also hide the second-level panel —
// otherwise the panel floats with no nav, the layout the user rejected.
test('collapsing the primary nav also collapses the second-level panel', () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ cursor: 'tok', workspaces: [] }) }));
  const qc = new QueryClient();
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/w/0xw/lineage']}>
        <Routes><Route path="/w/:wsId" element={<AppShell />}><Route path="lineage" element={<PanelProbe />} /></Route></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  expect(screen.getByText('panel:open')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Collapse navigation' }));
  expect(screen.getByText('panel:collapsed')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Expand navigation' }));
  expect(screen.getByText('panel:open')).toBeInTheDocument();
});

test('AppShell renders brand, nav items, and status bar', () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ cursor: 'tok', workspaces: [] }) }));
  const qc = new QueryClient();
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/w/0xw/lineage']}>
        <Routes><Route path="/w/:wsId" element={<AppShell />}><Route path="lineage" element={<div>page</div>} /></Route></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  expect(screen.getByText('MantaTrail')).toBeInTheDocument();
  expect(screen.getByRole('navigation')).toBeInTheDocument();
  expect(screen.getByText('Lineage')).toBeInTheDocument();
  expect(screen.getByTestId('status-bar')).toBeInTheDocument();
});
