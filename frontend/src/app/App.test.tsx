import { render, screen } from '@testing-library/react';
import { App } from './App';
import { Providers } from './Providers';
import { vi } from 'vitest';
vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ workspaces: [] }) }));
test('App boots to a no-workspace state', async () => {
  render(<Providers><App /></Providers>);
  expect(await screen.findByText(/No workspaces|Loading workspaces/)).toBeInTheDocument();
});
