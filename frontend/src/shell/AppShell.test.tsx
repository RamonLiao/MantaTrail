import { render, screen } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, vi } from 'vitest';
import { AppShell } from './AppShell';

afterEach(() => vi.restoreAllMocks());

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
